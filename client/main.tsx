import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  Link2,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  Utensils,
  Wallet,
  X,
} from "lucide-react"
import "@fontsource-variable/dm-sans"
import "@fontsource-variable/bricolage-grotesque"
import "./style.css"
import {
  money,
  type Action,
  type MealOption,
  type Mode,
  type OutsideOrder,
  type Status,
} from "../shared/model.js"
import {
  campusTime,
  clean,
  isPinned,
  ledger,
  nearestMeal,
  plan,
  rebalance,
  slotFor,
  withinPreference,
  type Occasion,
  type Rebalance,
} from "../shared/planner.js"
import { api, message, useMeals } from "./api.js"
import { usePlanner } from "./store.js"
import { dayName, ErrorText, formatDate, mealTime, Modal, priority, Veg } from "./ui.js"
import { Addresses, Preferences, Timetable } from "./Setup.js"
import {
  Budget,
  Hero,
  mealLimit,
  PackNote,
  PackPicker,
  Pick,
  PlanSummary,
  RebalanceNote,
  Reminder,
  Schedule,
} from "./Overview.js"
import { Details } from "./Details.js"
import { Spending } from "./Spending.js"

const navigation = [
  ["Overview", LayoutGrid],
  ["Meal plan", CalendarDays],
  ["Mess menu", Utensils],
  ["Spending", Wallet],
] as const
type Page = (typeof navigation)[number][0]
type Dialog = "preferences" | "address" | "reminder" | "connection" | "review" | "outside"
type Notification = { text: string; undo?: boolean; error?: boolean }

const istDateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
})

function App() {
  const { data, issue, now, save } = usePlanner()
  const [page, setPage] = useState<Page>("Overview")
  const [dialog, setDialog] = useState<Dialog>()
  const [slot, setSlot] = useState<string>()
  const [item, setItem] = useState<MealOption>()
  const [status, setStatus] = useState<Status>()
  const [connecting, setConnecting] = useState(false)
  const [networkError, setNetworkError] = useState("")
  const [notice, notify] = useState<Notification>()
  const [outsideOrders, setOutsideOrders] = useState<OutsideOrder[]>([])
  const [syncingOrders, setSyncingOrders] = useState(false)
  const [rebalanceNote, setRebalanceNote] = useState<Rebalance>()
  const autoSynced = useRef(false)
  const { profile } = data
  const { pack, buffer } = profile
  const live = status?.mode === "LIVE"
  const account = useMemo(() => ledger(data), [data])
  const available = mealLimit(account.remaining, live)
  const search = useMeals(status, profile, available)
  const result = useMemo(
    () => plan(data, search.items, now, account),
    [data, search.items, now, account],
  )
  const { remaining, occasions, ratings } = result
  const first = occasions[0]
  const ranked = result.alternatives(first)
  const selected = slot ? occasions.find((o) => o.slot === slot) : first
  const pendingOrders = useMemo(
    () =>
      outsideOrders.filter(
        (o) =>
          campusTime(new Date(o.placedAt)).date.startsWith(data.month + "-") &&
          !data.ignoredOrders.includes(o.orderId) &&
          !data.history.some((e) => e.kind === "spend" && e.orderId === o.orderId),
      ),
    [outsideOrders, data.month, data.ignoredOrders, data.history],
  )
  const location =
    status?.address?.addressLine ?? (live ? "Choose delivery address" : profile.location)
  const close = () => {
    setDialog(undefined)
    setItem(undefined)
    setSlot(undefined)
  }
  const edit = () => setDialog("preferences")
  const go = (next: Page) => {
    close()
    setPage(next)
    window.scrollTo({ top: 0 })
  }
  const review = (o: Occasion) => {
    setSlot(o.slot)
    setDialog("review")
  }
  const choose = (meal: MealOption, o: Occasion) => {
    setSlot(o.slot)
    setItem(meal)
    setDialog(undefined)
  }
  const fail = (e: unknown) => notify({ text: message(e), error: true })

  async function refresh() {
    try {
      const value = await api<Status>("status")
      setStatus(value)
      setNetworkError("")
      if (value.mode === "LIVE" && !value.address) setDialog("address")
    } catch (e) {
      setNetworkError(message(e))
    }
  }
  useEffect(() => {
    void refresh()
    if (new URLSearchParams(window.location.search).has("connection")) {
      notify({ text: "Couldn’t connect Swiggy. Try signing in again.", error: true })
      history.replaceState(null, "", "/")
    }
  }, [])
  useEffect(() => {
    if (!notice || notice.error) return
    const timer = setTimeout(() => notify(undefined), 5500)
    return () => clearTimeout(timer)
  }, [notice])
  async function syncOrders(showEmptyNotice: boolean) {
    if (syncingOrders) return
    setSyncingOrders(true)
    try {
      const res = await api<{ mode: Mode; orders: OutsideOrder[] }>("orders/outside", {})
      const fresh = res.orders.filter(
        (o) =>
          campusTime(new Date(o.placedAt)).date.startsWith(data.month + "-") &&
          !data.ignoredOrders.includes(o.orderId) &&
          !data.history.some((e) => e.kind === "spend" && e.orderId === o.orderId),
      )
      if (fresh.length) {
        setOutsideOrders(fresh)
        setDialog("outside")
      } else if (showEmptyNotice) {
        notify({ text: "You're up to date." })
      }
    } catch (error) {
      if (showEmptyNotice) fail(error)
    } finally {
      setSyncingOrders(false)
    }
  }
  useEffect(() => {
    if (status?.mode !== "LIVE" || !status.address || autoSynced.current) return
    autoSynced.current = true
    void syncOrders(false)
  }, [status])
  async function connect() {
    setConnecting(true)
    try {
      const { url } = await api<{ url: string }>("swiggy/connect", {})
      window.location.assign(url)
    } catch (error) {
      setConnecting(false)
      close()
      fail(error)
    }
  }
  async function disconnect() {
    try {
      autoSynced.current = false
      setStatus(await api<Status>("swiggy/disconnect", {}))
      close()
    } catch (error) {
      fail(error)
    }
  }
  async function undo() {
    try {
      await save({ type: "undo" })
      notify({ text: "Last change undone." })
    } catch (error) {
      fail(error)
    }
  }
  async function keep(o: Occasion) {
    await save({ type: "event", action: { kind: "skip", slot: o.slot, dish: o.dishes.join(", ") } })
    close()
    notify({ text: "Mess meal kept. Your plan has been updated.", undo: true })
  }
  async function rate(meal: MealOption, value: 1 | -1 | 0) {
    await save({ type: "event", action: { kind: "rating", id: meal.id, dish: meal.name, value } })
    if (value === -1) close()
    notify({
      text:
        value === -1
          ? "Removed from future picks."
          : value === 1
            ? "Added to your favourites."
            : "Removed from favourites.",
      undo: true,
    })
  }
  async function block(restaurant: string) {
    if (!profile.blocked.some((b) => clean(b) === clean(restaurant))) {
      await save({
        type: "profile",
        profile: { ...profile, blocked: [...profile.blocked, restaurant] },
      })
    }
    notify({ text: "Blocked " + restaurant + ". Undo in Preferences." })
  }
  async function countOutsideOrder(order: OutsideOrder) {
    const before = plan(data, search.items, now, account)
    const orderSlot = slotFor(order.placedAt, order.orderId, account.done)
    const action: Action = {
      kind: "spend",
      slot: orderSlot,
      dish: order.summary || order.restaurant || "Swiggy order",
      amount: order.amount,
      orderId: order.orderId,
      outside: true,
    }
    await save({ type: "event", action })
    const after = plan({ ...data, history: [...data.history, action] }, search.items, now)
    const summary = rebalance(before, after, profile, order.amount)
    if (summary.over <= 0 && summary.changes.length === 0) {
      notify({ text: "Counted " + money(order.amount) + ". Your plan is unchanged." })
    } else {
      setRebalanceNote(summary)
    }
    if (pendingOrders.length <= 1) setDialog(undefined)
  }
  async function ignoreOutsideOrder(orderId: string) {
    await save({ type: "ignore", orderId })
    if (pendingOrders.length <= 1) setDialog(undefined)
  }
  async function record(amount: number, orderId?: string, count = true) {
    if (!item || !selected || selected.slot !== slot)
      throw new Error("The selected meal has passed. Refresh the plan.")
    if (!count) {
      if (orderId) await save({ type: "ignore", orderId })
      close()
      notify({ text: "Order placed. Not counted toward your mess budget." })
      return
    }
    await save({
      type: "event",
      action: { kind: "spend", slot: selected.slot, dish: item.name, amount, orderId },
    })
    close()
    notify({
      text: orderId
        ? "Order " + orderId + " placed for " + money(amount)
        : "Simulated purchase of " + money(amount) + " recorded.",
      undo: !orderId,
    })
  }
  const picker = (
    <PackPicker
      value={pack}
      select={(value) => void save({ type: "pack", pack: value }).catch(fail)}
    />
  )
  const next = () => first && review(first)
  const source = status
    ? live
      ? "Live Swiggy MCP"
      : "Simulated"
    : networkError
      ? "Offline"
      : "Connecting…"
  function empty(): ReactNode {
    if (remaining <= 0)
      return remaining < 0
        ? "You’re " + money(-remaining) + " over budget. Paid picks are paused."
        : "No budget left for paid meals."
    if (!status) return "Checking connection…"
    if (live && !status.address)
      return <button onClick={() => setDialog("address")}>Choose a Swiggy address</button>
    if (search.loading) return "Finding meals…"
    if (search.error)
      return (
        <>
          <ErrorText text={search.error} />
          <button onClick={search.retry}>Retry</button>
          {live && (
            <button onClick={connect} disabled={connecting}>
              Reconnect Swiggy
            </button>
          )}
        </>
      )
    if (!ranked.length && first)
      return (
        <>
          <span>No available meals match your diet and budget.</span>
          <button
            onClick={() => {
              close()
              edit()
            }}
          >
            Review preferences
          </button>
        </>
      )
  }
  const blank = empty()
  const targetNote =
    !blank &&
    profile.target > 0 &&
    ranked.length > 0 &&
    !ranked.some((option) => withinPreference(option, profile)) ? (
      <small className="pack-note">
        No meals within {money(profile.target)} found. Showing the closest options.
      </small>
    ) : null
  const controls = (
    <div className="row">
      {live && (
        <button className="icon" title="Refresh live meals" onClick={search.retry}>
          <RefreshCw size={17} />
        </button>
      )}
      {picker}
    </div>
  )
  const hint = live ? "Open now · " : status ? "Simulated · " : ""
  const estimate = "Estimates include a " + money(buffer) + " fee buffer."
  return (
    <>
      <header>
        <div className="container topbar">
          <button className="brand" onClick={() => go("Overview")}>
            <img alt="" src="/mark.svg" />
            MessSync
          </button>
          <nav>
            {navigation.map(([name, Icon]) => (
              <button
                key={name}
                aria-current={page === name ? "page" : undefined}
                onClick={() => go(name)}
              >
                <Icon size={18} />
                {name}
              </button>
            ))}
          </nav>
          <div className="utilities">
            <button
              className={"mode " + (live ? "live" : "")}
              disabled={!status}
              onClick={() => setDialog("connection")}
            >
              <i />
              {source}
            </button>
            <button
              className={"icon bell " + (first ? "has" : "")}
              onClick={() => setDialog("reminder")}
              aria-label="Reminder preview"
            >
              <Bell size={21} />
            </button>
            <button className="avatar" onClick={edit} aria-label="Open preferences">
              {Array.from(profile.name)[0]?.toUpperCase()}
            </button>
          </div>
        </div>
      </header>
      <main className="container">
        <ErrorText text={issue} />
        {networkError && (
          <div className="row">
            <ErrorText text={networkError} />
            <button onClick={refresh}>Retry</button>
          </div>
        )}
        {page === "Overview" && (
          <>
            {rebalanceNote && (
              <RebalanceNote
                note={rebalanceNote}
                profile={profile}
                now={now}
                dismiss={() => setRebalanceNote(undefined)}
              />
            )}
            <div className="welcome between">
              <div>
                <h1>
                  Hey, {profile.name}!
                  <svg className="rays" viewBox="0 0 32 34" aria-hidden="true">
                    <path d="M5 13 10 3M12 19 26 10M15 26 28 28" />
                  </svg>
                </h1>
                <div className="subhead">
                  <button className="plain" onClick={live ? () => setDialog("address") : edit}>
                    <MapPin size={16} />
                    <span>{location}</span>
                    <ChevronDown size={14} />
                  </button>
                  <i />
                  {formatDate(campusTime(now).date, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  })}
                </div>
              </div>
              <div className="row wrap">
                <button onClick={() => void syncOrders(true)} disabled={!status || syncingOrders}>
                  <RefreshCw size={17} className={syncingOrders ? "spin" : undefined} />
                  {syncingOrders ? "Syncing…" : "Sync Swiggy orders"}
                </button>
                {!live && (
                  <button className="connect" onClick={connect} disabled={!status || connecting}>
                    <Link2 size={18} />
                    {connecting ? "Connecting…" : "Connect Swiggy"}
                  </button>
                )}
                <button className="settings" aria-label="Preferences" onClick={edit}>
                  <SlidersHorizontal size={17} />
                  <span>Preferences</span>
                </button>
              </div>
            </div>
            <div className="dashboard">
              <Hero
                now={now}
                occasion={first}
                show={next}
                skip={() => first && void keep(first).catch(fail)}
                edit={() => go("Mess menu")}
                reminder={() => setDialog("reminder")}
              />
              <Budget profile={profile} plan={result} open={() => go("Spending")} />
            </div>
            {first && (
              <section className="picks">
                <div className="between section-head">
                  <div>
                    <h2>Top picks for {first.meal.toLowerCase()}</h2>
                    <p>
                      {hint}
                      {estimate}
                    </p>
                  </div>
                  {controls}
                </div>
                {blank ? (
                  <div className="empty panel">{blank}</div>
                ) : (
                  <>
                    {targetNote}
                    <div className="cards">
                      {ranked.map((meal) => {
                        const favorite = ratings.get(meal.id) === 1
                        return (
                          <Pick
                            key={meal.id}
                            item={meal}
                            favorite={favorite}
                            pinned={isPinned(meal, profile)}
                            buffer={buffer}
                            open={() => choose(meal, first)}
                            heart={() => void rate(meal, favorite ? 0 : 1).catch(fail)}
                            block={() => void block(meal.restaurant).catch(fail)}
                          />
                        )
                      })}
                    </div>
                    <PackNote pack={pack} items={ranked} />
                  </>
                )}
              </section>
            )}
            <Schedule
              occasions={occasions.slice(0, 3)}
              now={now}
              buffer={buffer}
              select={review}
              more={() => go("Meal plan")}
            />
            {first && <Reminder occasion={first} now={now} open={next} />}
          </>
        )}
        {page === "Meal plan" && (
          <>
            <PlanSummary profile={profile} plan={result} now={now} edit={edit} />
            <div className="between section-head">
              <div>
                <h2>Meal preferences</h2>
                <p>Available funds are spread across the remaining weeks.</p>
              </div>
              {controls}
            </div>
            <PackNote pack={pack} items={ranked} />
            {targetNote}
            {blank && <div className="empty panel">{blank}</div>}
            <Schedule occasions={occasions} buffer={buffer} now={now} select={review} />
          </>
        )}
        {page === "Mess menu" && (
          <Timetable
            menu={data.menu}
            uploader={profile.name}
            save={save}
            done={(text) => {
              go("Overview")
              notify({ text: text ?? "Weekly menu saved. Your meal plan is ready." })
            }}
            vision={!!status?.vision}
          />
        )}
        {page === "Spending" && (
          <Spending
            data={data}
            plan={result}
            edit={edit}
            undo={undo}
            sync={() => void syncOrders(true)}
            syncing={syncingOrders}
          />
        )}
      </main>
      {dialog === "preferences" && (
        <Preferences profile={profile} save={save} close={close} reset={() => go("Overview")} />
      )}
      {dialog === "outside" && (
        <Modal title="Sync Swiggy orders" close={close}>
          <div className="stack">
            {pendingOrders.length === 0 ? (
              <p>You're up to date.</p>
            ) : (
              pendingOrders.map((o) => {
                const { date, minutes } = campusTime(new Date(o.placedAt))
                const orderSlot = slotFor(o.placedAt, o.orderId, account.done)
                const slotLabel = orderSlot.includes("-Extra-")
                  ? nearestMeal(minutes) + " (extra)"
                  : orderSlot.slice(11)
                return (
                  <div className="outside-order stack" key={o.orderId}>
                    <div className="between">
                      <strong>
                        {o.restaurant && o.summary
                          ? o.restaurant + " · " + o.summary
                          : (o.summary ?? o.restaurant ?? "Swiggy order")}
                      </strong>
                      <strong>{money(o.amount)}</strong>
                    </div>
                    <small>
                      {istDateTime.format(new Date(o.placedAt))} · Counts as {slotLabel} on{" "}
                      {formatDate(date, { day: "numeric", month: "short" })}
                    </small>
                    <div className="row">
                      <button
                        className="primary"
                        onClick={() => void countOutsideOrder(o).catch(fail)}
                      >
                        Count it
                      </button>
                      <button onClick={() => void ignoreOutsideOrder(o.orderId).catch(fail)}>
                        Not mine
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </Modal>
      )}
      {dialog === "address" && <Addresses close={close} change={setStatus} />}
      {dialog === "connection" && (
        <Modal title={source} close={close}>
          <div className="stack">
            <p>
              {live
                ? "Your account is connected. Prices and availability may change before checkout."
                : "Restaurant listings and purchases are simulated. Connect your Swiggy account for live menus and checkout."}
            </p>
            {live && <button onClick={() => setDialog("address")}>Delivery address</button>}
            <button className="primary" onClick={connect} disabled={connecting}>
              {live ? "Reconnect" : "Connect Swiggy"}
            </button>
            {live && <button onClick={disconnect}>Disconnect Swiggy</button>}
          </div>
        </Modal>
      )}
      {dialog === "reminder" && (
        <Modal title="Meal reminders" close={close}>
          {first ? (
            <Reminder occasion={first} now={now} open={next} />
          ) : (
            <p>No upcoming reminders.</p>
          )}
        </Modal>
      )}
      {dialog === "review" && selected && (
        <Modal title={dayName(selected.date, now) + " · " + selected.meal} close={close}>
          <div className="stack">
            <div>
              <small>
                {mealTime(selected.meal)} · {priority(selected)}
              </small>
              <h3>{selected.dishes.join(", ")}</h3>
              <p>{selected.reason}</p>
            </div>
            <p className="notice">
              {selected.pick
                ? "Planned estimate · " +
                  selected.pick.name +
                  " · " +
                  money(selected.pick.price + buffer)
                : "No paid allocation. Keeping the mess preserves your other meals."}
            </p>
            <small>
              {hint}
              {estimate}
            </small>
            {blank ??
              result.alternatives(selected).map((meal) => (
                <button key={meal.id} className="address" onClick={() => choose(meal, selected)}>
                  <Veg item={meal} />
                  <span>
                    <strong>{meal.name}</strong>
                    {meal.restaurant}
                  </span>
                  {money(meal.price + buffer)}
                  <ChevronRight size={16} />
                </button>
              ))}
            <button onClick={() => void keep(selected).catch(fail)}>Stick with mess</button>
          </div>
        </Modal>
      )}
      {item && selected && status && (
        <Details
          item={item}
          occasion={selected}
          remaining={remaining}
          buffer={buffer}
          status={status}
          close={close}
          favorite={ratings.get(item.id) === 1}
          rate={(value) => rate(item, value)}
          record={record}
          skip={() => keep(selected)}
        />
      )}
      {notice && (
        <div role={notice.error ? "alert" : "status"} className="toast">
          {notice.text}
          {notice.undo && <button onClick={undo}>Undo</button>}
          <button className="icon" aria-label="Dismiss" onClick={() => notify(undefined)}>
            <X size={16} />
          </button>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById("root")!).render(<App />)
