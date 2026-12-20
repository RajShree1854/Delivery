import { useEffect, useState } from "react"
import {
  dataSchema,
  type PlannerData,
  type Action,
  type Profile,
  type MessMeal,
} from "../shared/model.js"
import { campusTime, ledger, sampleMenu } from "../shared/planner.js"

const key = "mess-sync.v1"
const month = () => campusTime(new Date()).date.slice(0, 7)
function initial(): PlannerData {
  return {
    month: month(),
    revision: 0,
    history: [],
    profile: {
      name: "Aarav",
      location: "Hostel Block A",
      diet: "No restriction",
      dislikes: ["Lauki Kofta", "Karela", "Khichdi", "Upma"],
      budget: 250000,
      prior: 35000,
      target: 15000,
      buffer: 2000,
      pack: "Balanced",
      favoriteDishes: [],
      blocked: [],
    },
    menu: sampleMenu(),
    ignoredOrders: [],
  }
}

function current(data: PlannerData): PlannerData {
  if (data.month === month()) return data
  return {
    ...data,
    month: month(),
    profile: { ...data.profile, prior: 0 },
    history: data.history.filter((e) => e.kind === "rating"),
    ignoredOrders: [],
  }
}

function load() {
  const value = localStorage.getItem(key)
  return value ? current(dataSchema.parse(JSON.parse(value))) : initial()
}

type Change =
  | { type: "profile"; profile: Profile }
  | { type: "menu"; menu: MessMeal[] }
  | { type: "pack"; pack: Profile["pack"] }
  | { type: "event"; action: Action }
  | { type: "ignore"; orderId: string }
  | { type: "undo" }
  | { type: "reset" }

function update(data: PlannerData, change: Change) {
  switch (change.type) {
    case "profile":
      return { ...data, profile: change.profile }
    case "menu":
      return { ...data, menu: change.menu }
    case "pack":
      return { ...data, profile: { ...data.profile, pack: change.pack } }
    case "ignore":
      if (data.ignoredOrders.includes(change.orderId)) return data
      return { ...data, ignoredOrders: [...data.ignoredOrders, change.orderId] }
    case "reset":
      return initial()
    case "undo": {
      const index = data.history.findLastIndex((e) => e.kind !== "spend" || !e.orderId)
      if (index < 0) throw new Error("No change to undo.")
      return { ...data, history: data.history.toSpliced(index, 1) }
    }
    case "event": {
      const action = change.action
      if (action.kind !== "rating") {
        const account = ledger(data)
        if (account.done.has(action.slot)) throw new Error("This meal has already been recorded.")
        if (!action.slot.startsWith(data.month + "-"))
          throw new Error("This meal belongs to a different month. Reopen your plan.")
        if (action.kind === "spend" && !action.orderId && action.amount > account.remaining)
          throw new Error("That total exceeds your remaining budget.")
      }
      return { ...data, history: [...data.history, action] }
    }
  }
}

function read() {
  try {
    return { data: load(), issue: "" }
  } catch {
    return {
      data: initial(),
      issue: "Your saved plan could not be read. Reset the demo in Preferences to start again.",
    }
  }
}

export function usePlanner() {
  const [state, setState] = useState(read)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const sync = () => setState(read())
    const timer = setInterval(() => {
      setNow(new Date())
      setState((s) => (s.data.month === month() ? s : read()))
    }, 30000)
    window.addEventListener("storage", sync)
    return () => {
      clearInterval(timer)
      window.removeEventListener("storage", sync)
    }
  }, [])
  async function save(change: Change) {
    const commit = () => {
      const latest = change.type === "reset" ? state.data : load()
      if (
        (change.type === "profile" || change.type === "menu" || change.type === "undo") &&
        latest.revision !== state.data.revision
      )
        throw new Error("The plan changed in another tab. Reopen and try again.")
      const next = dataSchema.safeParse({
        ...update(latest, change),
        revision: latest.revision + 1,
      })
      if (!next.success) throw new Error("Check the fields and shorten any long entries.")
      localStorage.setItem(key, JSON.stringify(next.data))
      setState({ data: next.data, issue: "" })
    }
    if (navigator.locks) await navigator.locks.request(key, commit)
    else commit()
  }
  return { ...state, now, save }
}
export type Save = ReturnType<typeof usePlanner>["save"]
