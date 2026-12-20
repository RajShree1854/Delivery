import { useEffect, useState } from "react"
import type { MealOption, Mode, Profile, Status } from "../shared/model.js"

export function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again."
}

export async function api<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(55000)
  let response: Response
  try {
    response = await fetch("/api/" + path, {
      method: body === undefined ? "GET" : "POST",
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      headers:
        body instanceof File
          ? { "Content-Type": body.type }
          : { "Content-Type": "application/json" },
      body: body instanceof File ? body : JSON.stringify(body),
      cache: "no-store",
    })
  } catch {
    throw new Error("Connection interrupted. Check Swiggy before repeating any cart action.")
  }
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error("No response from the server. Try again.")
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || "Request failed. Try again.")
  return data
}

const noItems: MealOption[] = []
export function useMeals(status: Status | undefined, profile: Profile, budget: number) {
  const [version, reload] = useState(0)
  const [result, setResult] = useState<{ key: string; items: MealOption[]; error?: string }>()
  const { pack, diet, dislikes, target, buffer, favoriteDishes, blocked } = profile
  const location = status?.mode === "LIVE" ? status.address?.id : profile.location
  const mode = status?.mode
  const body = JSON.stringify({
    mode,
    location,
    budget,
    preferences: { pack, diet, dislikes, target, buffer, favoriteDishes, blocked },
  })
  const key = body + version
  const active = !!mode && !!location && budget > 0
  useEffect(() => {
    if (!active) return
    const abort = new AbortController()
    api<{ mode: Mode; items: MealOption[] }>("meals", JSON.parse(body), abort.signal)
      .then((data) => {
        if (mode !== data.mode) throw new Error("Connection changed. Reload the page.")
        if (!abort.signal.aborted) setResult({ key, items: data.items })
      })
      .catch((error) => {
        if (!abort.signal.aborted) setResult({ key, items: [], error: message(error) })
      })
    return () => abort.abort()
  }, [key, body, active, mode])
  const current = active && result?.key === key ? result : undefined
  return {
    items: current?.items ?? noItems,
    error: current?.error,
    loading: active && !current,
    retry: () => reload((v) => v + 1),
  }
}
