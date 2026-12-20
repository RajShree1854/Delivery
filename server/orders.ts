import { z } from "zod"
import { outsideOrderSchema, paise, type OutsideOrder } from "../shared/model.js"
import { campusTime } from "../shared/planner.js"
import type { Call } from "./mcp.js"

const cancelledStatus = /\b(cancel|cancelled|canceled|fail|failed|rejected|refunded)\b/i
const listSchema = z.object({
  orders: z.array(z.unknown()).optional(),
  data: z.object({ orders: z.array(z.unknown()).optional() }).optional(),
})
const orderCandidate = z
  .object({
    orderId: z.union([z.string(), z.number()]).optional(),
    order_id: z.union([z.string(), z.number()]).optional(),
    id: z.union([z.string(), z.number()]).optional(),
    status: z.string().optional(),
    orderStatus: z.string().optional(),
    order_status: z.string().optional(),
    normalizedStatus: z.string().optional(),
    totalAmount: z.unknown().optional(),
    orderTotal: z.unknown().optional(),
    order_total: z.unknown().optional(),
    total: z.unknown().optional(),
    amount: z.unknown().optional(),
    placedAt: z.unknown().optional(),
    createdAt: z.unknown().optional(),
    orderedAt: z.unknown().optional(),
    orderTime: z.unknown().optional(),
    created_at: z.unknown().optional(),
    order_time: z.unknown().optional(),
    timestamp: z.unknown().optional(),
    restaurantName: z.string().optional(),
    restaurant_name: z.string().optional(),
    restaurant: z.object({ name: z.string().optional() }).nullish(),
    summary: z.string().optional(),
    itemsSummary: z.string().optional(),
    items: z.array(z.object({ name: z.string().optional() })).optional(),
  })
  .passthrough()

function parseTimestamp(raw: unknown): number {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return NaN
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw)
  }
  if (typeof raw !== "string") return NaN
  const text = raw.trim()
  if (!text) return NaN
  if (/^\d+$/.test(text)) {
    const n = Number(text)
    if (!Number.isFinite(n) || n <= 0) return NaN
    return n < 1e12 ? Math.round(n * 1000) : Math.round(n)
  }
  const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/.test(text)
    ? text.replace(" ", "T") + "+05:30"
    : text
  const ms = Date.parse(normalized)
  return Number.isFinite(ms) && ms > 0 ? ms : NaN
}

function parseAmount(raw: unknown): number {
  if (typeof raw !== "number" && typeof raw !== "string") return NaN
  const n = z.coerce.number().safeParse(raw)
  if (!n.success || !Number.isFinite(n.data) || n.data <= 0) return NaN
  return paise(String(n.data))
}

function rawOrderId(raw: z.infer<typeof orderCandidate>): string | undefined {
  const id = raw.orderId ?? raw.order_id ?? raw.id
  if (id === undefined) return undefined
  const text = String(id).trim()
  return text || undefined
}

function rawOrderCancelled(raw: z.infer<typeof orderCandidate>): boolean {
  const status = raw.status ?? raw.orderStatus ?? raw.order_status ?? raw.normalizedStatus
  return !!status && cancelledStatus.test(status)
}

function extractOrdersArray(payload: unknown): unknown[] {
  const parsed = listSchema.safeParse(payload)
  if (!parsed.success) return []
  return parsed.data.orders ?? parsed.data.data?.orders ?? []
}

export function parseOrders(payload: unknown, now = new Date()): OutsideOrder[] {
  const currentMonth = campusTime(now).date.slice(0, 7)
  const out: OutsideOrder[] = []
  for (const item of extractOrdersArray(payload)) {
    const row = orderCandidate.safeParse(item)
    if (!row.success) continue
    const raw = row.data
    if (rawOrderCancelled(raw)) continue
    const orderId = rawOrderId(raw)
    if (!orderId) continue
    const amount = parseAmount(
      raw.totalAmount ?? raw.orderTotal ?? raw.order_total ?? raw.total ?? raw.amount,
    )
    if (!Number.isFinite(amount) || amount <= 0) continue
    const placedAt = parseTimestamp(
      raw.placedAt ??
        raw.createdAt ??
        raw.orderedAt ??
        raw.orderTime ??
        raw.created_at ??
        raw.order_time ??
        raw.timestamp,
    )
    if (!Number.isFinite(placedAt)) continue
    if (!campusTime(new Date(placedAt)).date.startsWith(currentMonth + "-")) continue
    const restaurantRaw = raw.restaurantName ?? raw.restaurant_name ?? raw.restaurant?.name
    const restaurant = restaurantRaw?.trim().slice(0, 180) || undefined
    const itemsText = raw.items
      ?.map((i) => i.name?.trim())
      .filter((n): n is string => !!n)
      .slice(0, 3)
      .join(", ")
    const summaryRaw = raw.summary ?? raw.itemsSummary ?? itemsText
    const summary = summaryRaw?.trim().slice(0, 180) || undefined
    const valid = outsideOrderSchema.safeParse({
      orderId: orderId.slice(0, 180),
      amount,
      placedAt,
      restaurant,
      summary,
    })
    if (valid.success) out.push(valid.data)
  }
  return out
}

export async function fetchOutsideOrders(
  call: Call,
  addressId: string,
  now = new Date(),
): Promise<OutsideOrder[]> {
  const payload = await call("get_food_orders", { addressId, orderCount: 15 })
  const parsed = parseOrders(payload, now)
  if (parsed.length) return parsed
  const rawList = extractOrdersArray(payload)
  const ids: string[] = []
  for (const item of rawList) {
    const row = orderCandidate.safeParse(item)
    if (!row.success || rawOrderCancelled(row.data)) continue
    const id = rawOrderId(row.data)
    const hasAmount = Number.isFinite(
      parseAmount(
        row.data.totalAmount ??
          row.data.orderTotal ??
          row.data.order_total ??
          row.data.total ??
          row.data.amount,
      ),
    )
    const hasTime = Number.isFinite(
      parseTimestamp(
        row.data.placedAt ??
          row.data.createdAt ??
          row.data.orderedAt ??
          row.data.orderTime ??
          row.data.created_at ??
          row.data.order_time ??
          row.data.timestamp,
      ),
    )
    if (id && (!hasAmount || !hasTime)) {
      ids.push(id)
      if (ids.length === 5) break
    }
  }
  if (!ids.length) return []
  const details = await Promise.allSettled(
    ids.map((orderId) => call("get_food_order_details", { orderId })),
  )
  const detailOrders = details
    .filter((d): d is PromiseFulfilledResult<Record<string, unknown>> => d.status === "fulfilled")
    .map((d) => d.value.order ?? d.value.data ?? d.value)
  return parseOrders({ orders: detailOrders }, now)
}

export function simulatedOrders(now: Date): OutsideOrder[] {
  const today = campusTime(now).date
  const yesterday = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10)
  const date = yesterday.slice(0, 7) === today.slice(0, 7) ? yesterday : today.slice(0, 7) + "-01"
  const ymd = date.replaceAll("-", "")
  return [
    {
      orderId: "SIM-" + ymd + "-1",
      restaurant: "Biryani Blues",
      summary: "Veg Dum Biryani",
      amount: 40000,
      placedAt: Date.parse(date + "T21:40:00+05:30"),
    },
    {
      orderId: "SIM-" + ymd + "-2",
      restaurant: "Chai Point",
      summary: "Samosa + Chai",
      amount: 14900,
      placedAt: Date.parse(date + "T16:30:00+05:30"),
    },
  ]
}
