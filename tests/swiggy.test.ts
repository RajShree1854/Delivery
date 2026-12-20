import { createHash, randomUUID } from "node:crypto"
import { test } from "node:test"
import assert from "node:assert/strict"
import { Access, base } from "../server/auth.js"
import { createApp } from "../server/app.js"
import { Basket } from "../server/checkout.js"
import { SwiggyFood } from "../server/swiggy.js"
import { readResult, type Call } from "../server/mcp.js"
import { cartSchema, type CartRequest } from "../shared/model.js"

test("only structured data is accepted", () => {
  assert.throws(() => readResult({ content: [{ text: '{"success":true}' }] }))
  assert.throws(() => readResult({ structuredContent: { success: false } }))
  assert.throws(() => readResult({ structuredContent: { items: [] }, isError: true }))
  assert.deepEqual(readResult({ structuredContent: { items: [] } }), { items: [] })
})

test("refresh is single-flight and ignores late 401s for replaced credentials", async (t) => {
  const old = {
    access_token: randomUUID(),
    refresh_token: randomUUID(),
    expires_at: Date.now() + 60000,
  }
  const access = new Access(old)
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ access_token: randomUUID(), refresh_token: randomUUID(), expires_in: 3600 }),
  )
  const renewed = await Promise.all(Array.from({ length: 20 }, () => access.get()))
  assert(renewed.every((v) => v === renewed[0]))
  assert.notEqual(renewed[0]?.access_token, old.access_token)
  assert.equal(await access.get(old), renewed[0])
  assert.equal(request.mock.callCount(), 1)
  access.revoke()
  await assert.rejects(access.get())
})

test("DCR, state, PKCE, authenticated MCP over HTTP, 401 recovery and session isolation", async (t) => {
  const origin = "http://localhost:4312"
  const app = await createApp(origin)
  t.after(() => app.close())
  const client = randomUUID()
  const code = randomUUID()
  const expected = origin + "/api/swiggy/callback"
  const credential = randomUUID()
  const refreshed = randomUUID()
  const refresh = randomUUID()
  let challenge = ""
  let exchanges = 0
  let refreshes = 0
  let addresses = 0
  const calls: string[] = []
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const body = JSON.parse(String(init?.body))
    if (url === base + "/auth/register") {
      assert.deepEqual(body.redirect_uris, [expected])
      return Response.json({ client_id: client })
    }
    if (url === base + "/auth/token") {
      if (body.grant_type === "refresh_token") {
        refreshes++
        assert.equal(body.refresh_token, refresh)
        return Response.json({
          access_token: refreshed,
          refresh_token: randomUUID(),
          expires_in: 7200,
        })
      }
      exchanges++
      assert.equal(body.code, code)
      assert.equal(body.redirect_uri, expected)
      assert.equal(body.grant_type, "authorization_code")
      assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"), challenge)
      return Response.json({ access_token: credential, refresh_token: refresh, expires_in: 3600 })
    }
    assert.equal(url, base + "/food")
    const bearer = new Headers(init?.headers).get("Authorization")
    if (bearer === "Bearer " + credential) return new Response(null, { status: 401 })
    assert.equal(bearer, "Bearer " + refreshed)
    const rpc = (result: object) => Response.json({ id: body.id, jsonrpc: "2.0", result })
    if (body.method === "initialize")
      return rpc({
        protocolVersion: body.params.protocolVersion,
        serverInfo: { name: "food", version: "1" },
        capabilities: { tools: {} },
      })
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 })
    assert.equal(body.method, "tools/call")
    const { name, arguments: args } = body.params
    calls.push(name)
    const respond = (structuredContent: object) => rpc({ content: [], structuredContent })
    if (name === "get_addresses") {
      addresses++
      return respond({
        addresses: [{ id: "house", addressLine: "Hostel", phoneNumber: randomUUID() }],
      })
    }
    assert.equal(args.addressId, "house")
    if (name === "search_restaurants")
      return respond({
        restaurants: [
          { name: "Open", id: "1", availabilityStatus: "OPEN" },
          { name: "Closed", id: "2", availabilityStatus: "CLOSED" },
        ],
      })
    if (name === "get_restaurant_menu") {
      assert.equal(args.restaurantId, "1")
      return respond({
        categories: [
          {
            subcategories: [
              {
                items: [
                  { id: "dish", name: "Rice", price: 82.5, isVeg: true, inStock: 1 },
                  { id: "stock", name: "Dal", price: 80, isVeg: true, inStock: 0 },
                  { id: "unknown", name: "Curry", price: 60, inStock: 1 },
                ],
              },
            ],
          },
        ],
      })
    }
    throw new Error("Unexpected MCP tool")
  })
  const post = (path: string, payload: object = {}, cookies: Record<string, string> = {}) =>
    app.inject({ method: "POST", url: "/api/" + path, headers: { origin }, payload, cookies })
  const login = await post("swiggy/connect")
  const redirect = new URL(login.json().url)
  const query = redirect.searchParams
  assert.equal(redirect.origin + redirect.pathname, base + "/auth/authorize")
  assert.equal(query.get("client_id"), client)
  assert.equal(query.get("code_challenge_method"), "S256")
  assert.equal(query.get("scope"), "mcp:tools")
  assert.equal(query.get("redirect_uri"), expected)
  challenge = query.get("code_challenge")!
  const flow = login.cookies[0]!
  assert(flow.httpOnly)
  const callback = (state: string) =>
    app.inject({
      method: "GET",
      url: "/api/swiggy/callback",
      query: { state, code },
      cookies: { ms_flow: flow.value },
    })
  assert.match(String((await callback(randomUUID())).headers.location), /failed/)
  assert.equal(exchanges, 0)
  const done = await callback(query.get("state")!)
  const cookie = done.cookies.find((c) => c.name === "ms_session")!
  assert(cookie.httpOnly)
  assert.equal(done.headers.location, "/")
  assert.match(String((await callback(query.get("state")!)).headers.location), /failed/)
  assert.equal(exchanges, 1)
  const jar = { ms_session: cookie.value }
  const body = {
    location: "house",
    preferences: {
      diet: "Vegetarian",
      pack: "Balanced",
      dislikes: [],
      target: 15000,
      buffer: 1000,
    },
    budget: 50000,
    mode: "LIVE",
  }
  assert.equal((await post("meals", body)).statusCode, 401)
  assert.equal((await post("meals", body, jar)).statusCode, 409)
  assert.equal((await post("meals", { ...body, mode: "SIMULATED" }, jar)).statusCode, 409)
  const list = await post("swiggy/addresses", { page: 1 }, jar)
  assert.equal(list.statusCode, 200)
  assert.equal(list.body.includes("phoneNumber"), false)
  assert.equal(addresses, 1)
  assert.equal(refreshes, 1)
  assert.equal((await post("swiggy/address", { id: "house" }, jar)).json().mode, "LIVE")
  const response = await post("meals", body, jar)
  assert.equal(response.json().items.length, 1)
  assert.equal(response.json().items[0].price, 8250)
  assert.deepEqual(calls, [
    "get_addresses",
    "search_restaurants",
    "search_restaurants",
    "search_restaurants",
    "get_restaurant_menu",
  ])
  assert.equal((await post("swiggy/disconnect", {}, jar)).json().mode, "SIMULATED")
  assert.equal((await post("meals", body, jar)).statusCode, 401)
})

test("cart is verified after coupons, limited, single-use and never automatically resubmitted", async () => {
  const basket = new Basket()
  const listing = {
    id: "r.i",
    restaurantId: "r",
    restaurant: "Cafe",
    itemId: "i",
    name: "Thali",
    price: 10000,
    veg: true,
  }
  basket.listings.set(listing.id, listing)
  let total = 0
  let count = 0
  let fail = false
  const call: Call = async (name, args): Promise<Record<string, unknown>> => {
    switch (name) {
      case "get_food_cart":
        return {
          addressId: "a",
          availablePaymentMethods: ["Cash"],
          data: {
            restaurant: { id: "r", name: "Cafe" },
            items: total ? [{ menu_item_id: "i", quantity: 1, name: "Thali" }] : [],
            pricing: { item_total: 100, taxes_and_charges: 5, delivery_charge: 15, to_pay: total },
          },
        }
      case "search_menu":
        assert.equal(args.restaurantIdOfAddedItem, "r")
        return {
          items: [{ menu_item_id: "i", name: "Thali", price: 100, isVeg: true, inStock: 1 }],
        }
      case "update_food_cart":
        assert.deepEqual(args.cartItems, [{ menu_item_id: "i", quantity: 1 }])
        total = 120
        return { success: true }
      case "fetch_food_coupons":
        return {
          coupon_sections: [
            {
              coupons: [
                { id: "SAVE", applicable: true },
                { id: "NO", applicable: false },
              ],
            },
          ],
        }
      case "apply_food_coupon":
        total = 110
        return { success: true }
      case "flush_food_cart":
        total = 0
        return { success: true }
      case "place_food_order":
        count++
        assert.equal(args.paymentMethod, "Cash")
        if (fail) throw new Error()
        return { normalizedStatus: "success", orderId: "ok" }
      default:
        throw new Error("Unexpected tool")
    }
  }
  const food = new SwiggyFood(call, basket)
  const use = (request: CartRequest) => food.cart("a", request)
  const get = async () => (await use({ action: "get" })).cart!
  const order = (quote: string, slot = "Lunch"): CartRequest => ({
    action: "order",
    confirmed: true,
    total: 11000,
    slot,
    quote,
  })
  assert.equal((await use({ action: "add", id: listing.id })).cart?.total, 12000)
  assert.deepEqual((await use({ action: "coupons" })).coupons, ["SAVE"])
  await assert.rejects(use({ action: "apply", code: "NO" }))
  const quote = (await use({ action: "apply", code: "SAVE" })).cart!.quote!
  assert(!cartSchema.safeParse({ ...order(quote), confirmed: false }).success)
  assert(!cartSchema.safeParse({ ...order(quote), total: 100001 }).success)
  total = 110.01
  await assert.rejects(use(order(quote)))
  total = 1000.01
  assert(!(await get()).quote)
  assert.equal(count, 0)
  total = 110
  const ready = order((await get()).quote!)
  assert.equal((await use(ready)).orderId, "ok")
  await assert.rejects(use(ready))
  assert.equal(count, 1)
  fail = true
  total = 0
  await use({ action: "add", id: listing.id })
  total = 110
  const uncertain = order((await get()).quote!, "Dinner")
  await assert.rejects(use(uncertain), /uncertain/)
  await assert.rejects(use(order((await get()).quote!, "Dinner")))
  assert.equal(count, 2)
  assert(!(await use({ action: "clear", confirmed: true })).cart)
})

test("searchMeals deduplicates restaurants across queries, filters low ratings and caps menu fetches", async () => {
  const basket = new Basket()
  const queries: string[] = []
  const menuIds: string[] = []
  const makeRestaurant = (
    id: string,
    avgRating: number,
    distanceKm = 2,
    deliveryTimeMinutes = 25,
  ) => ({
    id,
    name: "Rest " + id,
    availabilityStatus: "OPEN",
    avgRating,
    distanceKm,
    deliveryTimeMinutes,
  })
  const call: Call = async (name, args): Promise<Record<string, unknown>> => {
    if (name === "search_restaurants") {
      const q = String(args.query)
      queries.push(q)
      if (queries.length === 1) {
        return {
          restaurants: [
            makeRestaurant("dup", 4.6),
            makeRestaurant("low", 3.4),
            makeRestaurant("r1", 4.5),
            makeRestaurant("r2", 4.4),
            makeRestaurant("r3", 4.3),
          ],
        }
      }
      if (queries.length === 2) {
        return {
          restaurants: [
            makeRestaurant("dup", 4.6),
            makeRestaurant("r4", 4.2),
            makeRestaurant("r5", 4.1),
            makeRestaurant("r6", 4.0),
          ],
        }
      }
      return {
        restaurants: [
          makeRestaurant("dup", 4.6),
          makeRestaurant("r7", 3.9),
          makeRestaurant("r8", 3.8),
          makeRestaurant("r9", 3.7),
          makeRestaurant("r10", 3.6),
        ],
      }
    }
    if (name === "get_restaurant_menu") {
      const id = String(args.restaurantId)
      menuIds.push(id)
      return {
        categories: [
          {
            items: [{ id: "m-" + id, name: "Thali " + id, price: 100, isVeg: true, inStock: 1 }],
          },
        ],
      }
    }
    throw new Error("Unexpected tool")
  }
  const food = new SwiggyFood(call, basket)
  const results = await food.searchMeals(
    "addr",
    {
      diet: "Vegetarian",
      pack: "Balanced",
      dislikes: [],
      target: 15000,
      buffer: 1000,
      favoriteDishes: [],
      blocked: [],
    },
    50000,
  )
  assert.deepEqual(queries, ["veg meals", "thali", "combo"])
  assert.equal(menuIds.length, 8)
  assert.equal(new Set(menuIds).size, 8)
  assert.equal(menuIds.filter((id) => id === "dup").length, 1)
  assert.equal(menuIds.includes("low"), false)
  assert.equal(results.length, 8)
})
