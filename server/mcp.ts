import { setTimeout as delay } from "node:timers/promises"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { McpError } from "@modelcontextprotocol/sdk/types.js"
import { Access, base } from "./auth.js"
import { Problem, reconnect, unavailable } from "./errors.js"

type Tool =
  | "get_addresses"
  | "search_restaurants"
  | "get_restaurant_menu"
  | "search_menu"
  | "update_food_cart"
  | "get_food_cart"
  | "fetch_food_coupons"
  | "apply_food_coupon"
  | "flush_food_cart"
  | "place_food_order"
  | "get_food_orders"
  | "get_food_order_details"
export type Call = (name: Tool, params: Record<string, unknown>) => Promise<Record<string, unknown>>

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
export function readResult(result: Record<string, unknown>) {
  const payload = result.structuredContent
  if (
    result.isError ||
    !record(payload) ||
    payload.success === false ||
    !Object.keys(payload).length
  )
    unavailable()
  if (payload.success === true && record(payload.data) && !("addressId" in payload))
    return payload.data
  return payload
}

export async function withFood<T>(access: Access, work: (call: Call) => Promise<T>) {
  const client = new Client({ name: "mess-sync", version: "1.0.0" })
  const deadline = AbortSignal.timeout(32000)
  const transport = new StreamableHTTPClientTransport(new URL("/food", base), {
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 500,
      maxReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 2,
    },
    fetch: async (url, init) => {
      const headers = new Headers(init?.headers)
      const signal = AbortSignal.any([
        deadline,
        AbortSignal.timeout(14000),
        ...(init?.signal ? [init.signal] : []),
      ])
      const send = (credential: string) => {
        headers.set("Authorization", "Bearer " + credential)
        return fetch(url, { ...init, redirect: "error", headers, signal })
      }
      const current = await access.get()
      const response = await send(current.access_token)
      if (response.status !== 401) return response
      await response.body?.cancel()
      const next = await access.get(current)
      const retried = await send(next.access_token)
      if (retried.status === 401) {
        await retried.body?.cancel()
        access.revoke()
        reconnect()
      }
      return retried
    },
  })
  const call: Call = async (name, args) => {
    const run = async () =>
      readResult(
        await client.callTool({ name, arguments: args }, undefined, {
          timeout: 15000,
          signal: deadline,
        }),
      )
    const current = await access.get()
    try {
      return await run()
    } catch (error) {
      if (error instanceof McpError && error.code === -32001) {
        await access.get(current)
        return run()
      }
      if (
        error instanceof StreamableHTTPError &&
        error.code &&
        [502, 503, 504].includes(error.code) &&
        /^(get_|search_|fetch_)/.test(name)
      ) {
        await delay(400, undefined, { signal: deadline })
        return run()
      }
      throw error
    }
  }
  try {
    await client.connect(transport, { timeout: 15000, signal: deadline })
    return await work(call)
  } catch (error) {
    if (error instanceof Problem) throw error
    unavailable()
  } finally {
    await client.close()
  }
}
