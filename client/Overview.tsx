import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Ban,
  Bell,
  CalendarDays,
  ChevronRight,
  Clock3,
  Dumbbell,
  Heart,
  Info,
  Leaf,
  SlidersHorizontal,
  Sparkles,
  Star,
  Wallet,
  X,
  Zap,
} from "lucide-react"
import { cartLimit, money, packs, type MealOption, type Profile } from "../shared/model.js"
import { campusTime, protein, type Occasion, type Plan, type Rebalance } from "../shared/planner.js"
import { dayName, formatDate, mealTime, Photo, priority, Veg } from "./ui.js"

interface BudgetProps {
  plan: Plan
  profile: Profile
  open: () => void
}
export function Budget({ plan, profile, open }: BudgetProps) {
  const { spent, remaining, planned, free } = plan
  const ratios = [spent, planned, Math.max(0, free)].map((v) =>
    Math.min(100, (v / Math.max(1, profile.budget)) * 100),
  )
  let offset = 0
  return (
    <section className="panel budget">
      <div className="between">
        <h2>
          <Wallet size={21} /> Monthly budget
        </h2>
        <button className="icon" onClick={open} aria-label="View spending">
          <ArrowUpRight size={19} />
        </button>
      </div>
      <div className="breakdown">
        <div className="ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="53" className="empty-ring" />
            {ratios.map((v, i) => {
              const start = offset
              offset += v
              const length = v >= 100 ? 100 : Math.max(0, v - 1.2)
              return (
                <circle
                  key={i}
                  className={"slice-" + i}
                  cx="60"
                  cy="60"
                  r="53"
                  pathLength={100}
                  strokeDasharray={length + " " + (100 - length)}
                  strokeDashoffset={-start}
                />
              )
            })}
          </svg>
          <div className={Math.abs(remaining) > 999999 ? "small-number" : ""}>
            <strong>{money(Math.abs(remaining))}</strong>
            <small>{remaining < 0 ? "over budget" : "left"}</small>
          </div>
        </div>
        <div className="legend">
          {[
            ["Spent", spent],
            ["Planned", planned],
            ["Unallocated", Math.max(0, free)],
          ].map(([name, amount], i) => (
            <div className="between" key={i}>
              <span>
                <i className={"slice-" + i} />
                {name}
              </span>
              <strong>{money(Number(amount))}</strong>
            </div>
          ))}
        </div>
      </div>
      <div className="between budget-foot">
        <span>Monthly limit</span>
        <strong>{money(profile.budget)}</strong>
      </div>
    </section>
  )
}

interface HeroProps {
  now: Date
  occasion?: Occasion
  show: () => void
  skip: () => void
  edit: () => void
  reminder: () => void
}
export function Hero({ now, occasion: o, show, skip, edit, reminder }: HeroProps) {
  const when = o && dayName(o.date, now)
  return (
    <section className="hero">
      <img src="/tiffin.webp" alt="" />
      <div className="hero-text">
        <div className="eyebrow">
          <span className="pulse" />
          {o ? "Next likely skip" : "Mess first"}
        </div>
        {o ? (
          <>
            <div className="hero-heading">
              <h2>
                {o.meal} {when === "Today" || when === "Tomorrow" ? when.toLowerCase() : when}
              </h2>
              <button className="time" title="Preview reminder" onClick={reminder}>
                <Clock3 size={15} />
                {mealTime(o.meal)}
              </button>
            </div>
            <p className="dish">{o.dishes.join(", ")}</p>
            <p className="reason">
              <Info size={15} />
              {o.reason}
            </p>
            <div className="row actions">
              <button className="primary" onClick={show}>
                View alternatives <ArrowDown size={17} />
              </button>
              <button className="plain" onClick={skip}>
                Stick with mess
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>No skips ahead</h2>
            <p>Your reviewed menu has no more predicted skips this month.</p>
            <button className="primary" onClick={edit}>
              Edit mess menu <ArrowRight size={16} />
            </button>
          </>
        )}
      </div>
    </section>
  )
}

export function PackPicker({
  value,
  select,
}: {
  value: Profile["pack"]
  select: (pack: Profile["pack"]) => void
}) {
  return (
    <div className="packs" role="group" aria-label="Meal preference">
      {packs.map((pack, i) => {
        const Icon = [Sparkles, Zap, Dumbbell][i]!
        return (
          <button key={pack} aria-pressed={value === pack} onClick={() => select(pack)}>
            <Icon size={17} />
            {pack}
          </button>
        )
      })}
    </div>
  )
}

export function Pick({
  item,
  favorite,
  pinned = false,
  buffer,
  open,
  heart,
  block,
}: {
  item: MealOption
  favorite: boolean
  pinned?: boolean
  buffer: number
  open: () => void
  heart: () => void
  block: () => void
}) {
  const discounted = item.originalPrice !== undefined && item.originalPrice > item.price
  const pct = discounted
    ? Math.max(1, Math.round(((item.originalPrice! - item.price) / item.originalPrice!) * 100))
    : 0
  const badge = pinned ? "Your favorite · " + pct + "% off" : discounted ? pct + "% off" : undefined
  return (
    <article className="panel pick">
      <button className="pick-main" onClick={open} aria-label={"View " + item.name}>
        <Photo item={item} />
        <div className="pick-body">
          {badge && <span className={"badge" + (pinned ? " pinned" : "")}>{badge}</span>}
          <div className="between">
            <h3>
              <Veg item={item} />
              {item.name}
            </h3>
            <span className="price-group">
              {discounted && <s className="old-price">{money(item.originalPrice! + buffer)}</s>}
              <strong>{money(item.price + buffer)}</strong>
            </span>
          </div>
          <div className="between muted">
            <span>{item.restaurant}</span>
            {item.rating && (
              <span className="rating">
                <Star size={15} fill="currentColor" />
                {item.rating.toFixed(1)}
              </span>
            )}
          </div>
          <small className="muted">
            {money(item.price)} + {money(buffer)} fees
          </small>
        </div>
      </button>
      <div className="pick-actions">
        <button
          aria-label={"Block " + item.restaurant}
          title={"Block " + item.restaurant}
          className="icon"
          onClick={block}
        >
          <Ban size={17} />
        </button>
        <button
          aria-pressed={favorite}
          aria-label={(favorite ? "Unlike " : "Like ") + item.name}
          className="icon heart"
          onClick={heart}
        >
          <Heart size={19} fill={favorite ? "currentColor" : "none"} />
        </button>
      </div>
    </article>
  )
}

export function PackNote({ pack, items }: { pack: Profile["pack"]; items: MealOption[] }) {
  if (pack === "Balanced") return null
  const hasProtein = items.some((item) => protein(item.name))
  return (
    <small className="pack-note">
      {pack === "Exam Week"
        ? "Faster delivery gets priority when an ETA is available."
        : hasProtein
          ? "Protein suggestions use dish ingredients. Nutrition is unverified."
          : "No protein matches found. Showing other eligible meals."}
    </small>
  )
}

interface ListProps {
  occasions: Occasion[]
  now: Date
  buffer: number
  select: (o: Occasion) => void
  more?: () => void
}
export function Schedule({ occasions, now, buffer, select, more }: ListProps) {
  return (
    <section className="schedule">
      <div className="between">
        <h2>{more ? "Upcoming skips" : "Predicted skips"}</h2>
        {more && (
          <button className="plain" onClick={more}>
            View meal plan <ArrowRight size={17} />
          </button>
        )}
      </div>
      <div className="panel">
        {occasions.length === 0 ? (
          <p className="empty">No predicted skips left this month.</p>
        ) : (
          occasions.map((o) => (
            <button className="meal-row" onClick={() => select(o)} key={o.slot}>
              <span className="calendar">
                <strong>{o.date.slice(-2)}</strong>
                {o.day.slice(0, 3)}
              </span>
              <span>
                <strong>
                  {dayName(o.date, now)} · {o.meal}
                </strong>
                <small>{o.dishes.join(", ")}</small>
              </span>
              <span>
                <strong className={"priority p" + o.priority}>{priority(o)}</strong>
                <small>{o.reason}</small>
              </span>
              <span>
                <strong>{o.pick?.name ?? "Mess meal"}</strong>
                <small>
                  {o.pick ? money(o.pick.price + buffer) + " estimated" : "No paid allocation"}
                </small>
              </span>
              <ChevronRight size={19} />
            </button>
          ))
        )}
      </div>
    </section>
  )
}

export function Reminder({
  occasion: o,
  now,
  open,
}: {
  occasion: Occasion
  now: Date
  open: () => void
}) {
  return (
    <div className="reminder">
      <div className="round">
        <Bell />
      </div>
      <div>
        <strong>
          Reminder preview · {dayName(o.date, now)}, {mealTime(o.meal, 1)}
        </strong>
        <p>
          {o.reason}{" "}
          {o.pick
            ? "Consider " + o.pick.name + " from " + o.pick.restaurant + "."
            : "The mess remains your default."}
        </p>
      </div>
      <button className="plain" onClick={open}>
        Review <ArrowRight size={16} />
      </button>
    </div>
  )
}

export function PlanSummary({
  plan,
  profile,
  now,
  edit,
}: {
  plan: Plan
  profile: Profile
  now: Date
  edit: () => void
}) {
  return (
    <>
      <div className="page-head between">
        <div>
          <h1>{formatDate(campusTime(now).date, { month: "long" })} meal plan</h1>
          <p>Provisional estimates include a {money(profile.buffer)} buffer per meal.</p>
        </div>
        <button onClick={edit}>
          <SlidersHorizontal size={17} />
          Preferences
        </button>
      </div>
      <div className="summary panel">
        <div>
          <CalendarDays />
          <span>
            <small>Meals planned</small>
            <strong>
              {plan.funded} of {plan.occasions.length}
            </strong>
          </span>
        </div>
        <div>
          <Wallet />
          <span>
            <small>Planned total</small>
            <strong>{money(plan.planned)}</strong>
          </span>
        </div>
        <div>
          <Leaf />
          <span>
            <small>{plan.free < 0 ? "Over budget" : "Unallocated"}</small>
            <strong>{money(Math.abs(plan.free))}</strong>
          </span>
        </div>
        <div>
          <Info />
          <span>
            <small>Uncovered</small>
            <strong>{plan.occasions.length - plan.funded}</strong>
          </span>
        </div>
      </div>
    </>
  )
}

export function RebalanceNote({
  note,
  profile,
  now,
  dismiss,
}: {
  note: Rebalance
  profile: Profile
  now: Date
  dismiss: () => void
}) {
  const headline =
    note.over > 0 && note.changes.length
      ? profile.name +
        ", that order was " +
        money(note.over) +
        " over your " +
        money(profile.target) +
        " per-meal target. I've re-balanced your next " +
        note.changes.length +
        " planned picks to " +
        money(note.range[0]) +
        "–" +
        money(note.range[1]) +
        " so you can still finish under " +
        money(profile.budget) +
        "."
      : note.over > 0
        ? profile.name +
          ", that order was " +
          money(note.over) +
          " over your " +
          money(profile.target) +
          " per-meal target."
        : profile.name +
          ", I've re-balanced your next " +
          note.changes.length +
          " planned picks to " +
          money(note.range[0]) +
          "–" +
          money(note.range[1]) +
          " to keep you under " +
          money(profile.budget) +
          "."
  return (
    <div role="status" className="rebalance stack">
      <div className="between">
        <strong>{headline}</strong>
        <button className="icon" aria-label="Dismiss" onClick={dismiss}>
          <X size={16} />
        </button>
      </div>
      {note.changes.length > 0 && (
        <ul className="rebalance-list">
          {note.changes.map((c) => (
            <li key={c.slot}>
              {dayName(c.date, now)} {c.meal}:{" "}
              {c.from ? c.from.name + " " + money(c.from.price + profile.buffer) : "Mess meal"} →{" "}
              {c.to.name} {money(c.to.price + profile.buffer)}
            </li>
          ))}
        </ul>
      )}
      {note.short > 0 && <small>{note.short} planned meals can't be funded this month.</small>}
    </div>
  )
}

export function mealLimit(remaining: number, live: boolean) {
  return live ? Math.min(cartLimit, remaining) : remaining
}
