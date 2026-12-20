import fastifyCookie from "@fastify/cookie"
import helmet from "@fastify/helmet"
import rateLimit from "@fastify/rate-limit"
import Fastify, { type FastifyRequest } from "fastify"
import { z } from "zod"
import {
  campusPublishSchema,
  cartSchema,
  imageLimit,
  searchSchema,
  shortText,
  type Address,
  type Status,
} from "../shared/model.js"
import { Access, authorize, exchange, randomId } from "./auth.js"
import { CampusStore } from "./campus.js"
import { Basket } from "./checkout.js"
import { simulated } from "./commerce.js"
import { Problem, reconnect } from "./errors.js"
import { withFood } from "./mcp.js"
import { fetchOutsideOrders, simulatedOrders } from "./orders.js"
import { SwiggyFood } from "./swiggy.js"
import { extract } from "./vision.js"

interface Session {
  access: Access
  expires: number
  addresses: Map<string, Address>
  address?: Address
  basket: Basket
  busy: boolean
}

const lifetime = 30 * 86400
export const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65535)
  .parse(process.env.PORT ?? 3000)

function resolveOrigin() {
  if (process.env.APP_ORIGIN) return process.env.APP_ORIGIN
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL
  }
  if (process.env.VERCEL_BRANCH_URL) return "https://" + process.env.VERCEL_BRANCH_URL
  if (process.env.VERCEL_URL) return "https://" + process.env.VERCEL_URL
  return "http://localhost:" + port
}

export const origin = resolveOrigin()
const addressRequired = () => {
  throw new Problem(409, "Choose a Swiggy delivery address before continuing.")
}

export async function createApp(url = origin) {
  const publicUrl = new URL(url)
  const secure = publicUrl.protocol === "https:"
  if (
    publicUrl.origin !== url ||
    (!secure && (publicUrl.protocol !== "http:" || publicUrl.hostname !== "localhost"))
  )
    throw new Error("APP_ORIGIN must be an HTTPS origin or http://localhost with the app port.")
  const redirect = url + "/api/swiggy/callback"
  const allowedOrigins = new Set([url])
  if (!process.env.APP_ORIGIN && url === origin && process.env.VERCEL === "1") {
    for (const host of [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ]) {
      if (host) allowedOrigins.add("https://" + host)
    }
  }
  const cookie = { httpOnly: true, sameSite: "lax", path: "/", secure } as const
  const pending = new Map<string, { verifier: string; state: string; expires: number }>()
  const sessions = new Map<string, Session>()
  const campus = new CampusStore()
  const cleanup = setInterval(() => {
    const now = Date.now()
    for (const [key, s] of pending) if (s.expires <= now) pending.delete(key)
    for (const [key, s] of sessions)
      if (s.expires <= now) {
        s.access.revoke()
        sessions.delete(key)
      }
  }, 60000).unref()
  const app = Fastify({ logger: false, requestTimeout: 60000, bodyLimit: 32768 })
  app.addHook("onClose", async () => {
    clearInterval(cleanup)
  })
  await app.register(fastifyCookie)
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "img-src": ["'self'", "blob:", "https://*.swiggy.com"],
        "frame-ancestors": ["'none'"],
        "upgrade-insecure-requests": secure ? [] : null,
      },
    },
    referrerPolicy: { policy: "no-referrer" },
    strictTransportSecurity: secure,
  })
  await app.register(rateLimit, { max: 150, timeWindow: "1 minute" })
  app.setErrorHandler((error, _, reply) => {
    if (error instanceof Problem) return reply.code(error.status).send({ error: error.message })
    if (error instanceof z.ZodError)
      return reply.code(400).send({ error: "Check the values and try again." })
    const status = error instanceof Error && "statusCode" in error ? Number(error.statusCode) : 0
    if (status >= 400 && status < 500)
      return reply.code(status).send({
        error:
          status === 429
            ? "Too many requests. Please wait a minute."
            : "Invalid request or file size.",
      })
    return reply.code(502).send({ error: "The service is unavailable. Please try again." })
  })
  app.addHook("onRequest", async (req, reply) => {
    if (!req.url.startsWith("/api/")) return
    reply.header("Cache-Control", "no-store")
    if (req.method === "POST" && !allowedOrigins.has(req.headers.origin ?? ""))
      throw new Problem(403, "Open MessSync at " + url + " to continue.")
  })

  function session(req: FastifyRequest) {
    const key = req.cookies.ms_session
    const entry = key && sessions.get(key)
    if (!entry || entry.expires <= Date.now()) return
    return entry
  }
  function connected(req: FastifyRequest) {
    return session(req) ?? reconnect()
  }
  function remove(req: FastifyRequest) {
    const key = req.cookies.ms_session
    if (!key) return
    sessions.get(key)?.access.revoke()
    sessions.delete(key)
  }
  function status(req: FastifyRequest): Status {
    const current = session(req)
    return {
      mode: current ? "LIVE" : "SIMULATED",
      address: current?.address,
      vision: !!process.env.GEMINI_API_KEY?.trim(),
    }
  }

  app.get("/api/status", async (req) => status(req))
  app.post("/api/swiggy/connect", { config: { rateLimit: { max: 6 } } }, async (req, reply) => {
    if (pending.size >= 2000 || sessions.size >= 5000)
      throw new Problem(503, "Connection limit reached. Try again later.")
    const flow = await authorize(redirect)
    const key = randomId()
    if (req.cookies.ms_flow) pending.delete(req.cookies.ms_flow)
    pending.set(key, { verifier: flow.verifier, state: flow.state, expires: Date.now() + 600000 })
    reply.setCookie("ms_flow", key, { ...cookie, maxAge: 600 })
    return { url: flow.url }
  })
  app.get("/api/swiggy/callback", async (req, reply) => {
    const query = z
      .object({ state: z.string(), code: z.string().min(1).max(4096) })
      .safeParse(req.query)
    const key = req.cookies.ms_flow
    const flow = key && pending.get(key)
    if (
      !key ||
      !flow ||
      !query.success ||
      flow.state !== query.data.state ||
      flow.expires <= Date.now()
    )
      return reply.redirect("/?connection=failed")
    pending.delete(key)
    reply.clearCookie("ms_flow", cookie)
    try {
      const access = new Access(await exchange(query.data.code, flow.verifier, redirect))
      const id = randomId()
      remove(req)
      sessions.set(id, {
        access,
        expires: Date.now() + lifetime * 1000,
        addresses: new Map(),
        basket: new Basket(),
        busy: false,
      })
      reply.setCookie("ms_session", id, { ...cookie, maxAge: lifetime })
      return reply.redirect("/")
    } catch {
      return reply.redirect("/?connection=failed")
    }
  })
  app.post("/api/swiggy/disconnect", async (req, reply) => {
    if (session(req)?.busy) throw new Problem(409, "Wait for the current cart operation.")
    remove(req)
    reply.clearCookie("ms_session", cookie)
    return status(req)
  })
  app.post("/api/swiggy/addresses", async (req) => {
    const s = connected(req)
    const { page } = z.object({ page: z.int().min(1).max(100) }).parse(req.body)
    const list = await withFood(s.access, (call) => new SwiggyFood(call, s.basket).addresses(page))
    for (const a of list.addresses) s.addresses.set(a.id, a)
    return list
  })
  app.post("/api/swiggy/address", async (req) => {
    const s = connected(req)
    if (s.busy) throw new Problem(409, "Wait for the current cart operation.")
    const { id } = z.object({ id: shortText }).parse(req.body)
    const address = s.addresses.get(id)
    if (!address) return addressRequired()
    s.address = address
    s.basket = new Basket(s.basket.submitted)
    return status(req)
  })
  app.post("/api/meals", async (req) => {
    const { mode, location, preferences, budget } = searchSchema.parse(req.body)
    const s = session(req)
    if (mode === "LIVE" && !s) reconnect()
    if (!s)
      return {
        mode: "SIMULATED",
        items: await simulated.searchMeals(location, preferences, budget),
      }
    if (mode !== "LIVE" || s.address?.id !== location) return addressRequired()
    const items = await withFood(s.access, (call) =>
      new SwiggyFood(call, s.basket).searchMeals(location, preferences, budget),
    )
    return { mode: "LIVE", items }
  })
  app.post("/api/orders/outside", async (req) => {
    const s = session(req)
    if (!s) return { mode: "SIMULATED" as const, orders: simulatedOrders(new Date()) }
    if (!s.address) return addressRequired()
    const orders = await withFood(s.access, (call) =>
      fetchOutsideOrders(call, s.address!.id, new Date()),
    )
    return { mode: "LIVE" as const, orders }
  })
  app.post("/api/swiggy/cart", async (req) => {
    const { addressId, request } = z
      .object({ addressId: shortText, request: cartSchema })
      .parse(req.body)
    const s = connected(req)
    if (s.address?.id !== addressId) return addressRequired()
    if (s.busy) throw new Problem(409, "Another cart operation is already running.")
    s.busy = true
    try {
      return await withFood(s.access, (call) =>
        new SwiggyFood(call, s.basket).cart(addressId, request),
      )
    } finally {
      s.busy = false
    }
  })
  app.addContentTypeParser(
    ["image/jpeg", "image/png"],
    { parseAs: "buffer", bodyLimit: imageLimit },
    (_, bytes, done) => done(null, bytes),
  )
  app.post(
    "/api/menu/extract",
    { bodyLimit: imageLimit, config: { rateLimit: { max: 5 } } },
    async (req) => {
      if (!Buffer.isBuffer(req.body)) throw new Problem(400, "Upload a JPG or PNG image.")
      return { menu: await extract(req.body) }
    },
  )
  app.get("/api/campus", async () => campus.list())
  app.get("/api/campus/menu", async (req) => {
    const { college, hostel } = z.object({ college: shortText, hostel: shortText }).parse(req.query)
    return campus.get(college, hostel)
  })
  app.post("/api/campus/menu", async (req) => {
    const payload = campusPublishSchema.parse(req.body)
    return campus.publish(payload)
  })
  return app
}
