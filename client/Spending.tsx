import { RefreshCw, RotateCcw, SlidersHorizontal } from "lucide-react"
import { money, type PlannerData } from "../shared/model.js"
import type { Plan } from "../shared/planner.js"
import { Budget } from "./Overview.js"

function formatSlot(slot: string) {
  if (/^\d{4}-\d{2}-\d{2}-Extra-/.test(slot)) return slot.slice(0, 10)
  return slot.replace(/-(?=[A-Za-z])/, " · ")
}

export function Spending({
  data,
  plan,
  edit,
  undo,
  sync,
  syncing,
}: {
  data: PlannerData
  plan: Plan
  edit: () => void
  undo: () => void
  sync: () => void
  syncing: boolean
}) {
  const events = data.history.toReversed()
  const reversible = events.some((e) => e.kind !== "spend" || !e.orderId)
  return (
    <section className="stack">
      <div className="page-head between">
        <div>
          <h1>Spending</h1>
          <p>Track this month’s orders and planner changes.</p>
        </div>
        <div className="row wrap">
          <button onClick={sync} disabled={syncing}>
            <RefreshCw size={17} className={syncing ? "spin" : undefined} />
            {syncing ? "Syncing…" : "Sync Swiggy orders"}
          </button>
          <button onClick={edit}>
            <SlidersHorizontal size={17} />
            Edit budget
          </button>
        </div>
      </div>
      <div className="ledger">
        <Budget plan={plan} profile={data.profile} open={edit} />
        <div className="panel activity">
          <div className="between">
            <h2>Activity</h2>
            <button className="plain" onClick={undo} disabled={!reversible}>
              <RotateCcw size={16} />
              Undo last change
            </button>
          </div>
          {events.map((e, i) => (
            <div className="between entry" key={events.length - i}>
              <span>
                <strong>{e.dish}</strong>
                <small>
                  {e.kind === "rating"
                    ? e.value === 1
                      ? "Liked"
                      : e.value === -1
                        ? "Disliked"
                        : "Removed rating"
                    : formatSlot(e.slot) +
                      " · " +
                      (e.kind === "skip"
                        ? "Kept mess meal"
                        : e.outside
                          ? "Outside order · Swiggy #" + e.orderId
                          : e.orderId
                            ? "Swiggy #" + e.orderId
                            : "Simulated purchase")}
                </small>
              </span>
              {e.kind === "spend" && <strong>{money(e.amount)}</strong>}
            </div>
          ))}
          <div className="between entry">
            <span>Prior spending</span>
            <strong>{money(data.profile.prior)}</strong>
          </div>
          <small>
            Undo applies to feedback, skipped meals and simulations. Real orders remain in your
            history.
          </small>
        </div>
      </div>
    </section>
  )
}
