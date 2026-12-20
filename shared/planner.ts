import {
  days,
  hours,
  meals,
  type PlannerData,
  type MealOption,
  type Preferences,
  type Profile,
  type MessMeal,
} from "./model.js"

const india = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
export function campusTime(now: Date) {
  const p = Object.fromEntries(india.formatToParts(now).map((t) => [t.type, t.value]))
  return {
    date: [p.year, p.month, p.day].join("-"),
    minutes: Number(p.hour) * 60 + Number(p.minute),
  }
}

export const splitDishes = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((d) => d.trim())
    .filter(Boolean)

const sampleDishes = [
  ["Poha, Tea", "Rajma, Jeera Rice, Salad", "Samosa", "Karela Fry, Dal, Roti"],
  ["Idli, Sambar", "Lauki Kofta, Rice, Roti", "Fruit", "Paneer Masala, Roti"],
  ["Upma, Chutney", "Chole, Rice, Raita", "Tea, Biscuits", "Khichdi, Curd, Papad"],
  ["Aloo Paratha", "Karela Fry, Dal Tadka, Rice", "Bhel", "Veg Pulao, Raita"],
  ["Dosa, Chutney", "Lauki Kofta, Dal Tadka, Roti", "Sandwich", "Aloo Gobi, Dal, Rice"],
  ["Upma, Chutney", "Bhindi, Roti, Dal", "Pav Bhaji", "Khichdi, Curd, Pickle"],
  ["Bread, Jam", "Veg Biryani, Raita", "Pakora", "Lauki Kofta, Roti, Rice"],
] as const

export function sampleMenu(): MessMeal[] {
  return days.flatMap((day, i) =>
    meals.map((meal, j) => ({
      day,
      meal,
      dishes: splitDishes(sampleDishes[i]![j]!),
      needs_review: false,
    })),
  )
}
export const clean = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\d]+/gu, " ")
    .trim()
export const matchesEither = (a: string, b: string) => {
  const ca = clean(a)
  const cb = clean(b)
  return !!ca && !!cb && (ca.includes(cb) || cb.includes(ca))
}
const contains = (s: string, word: string) =>
  !!clean(word) && (" " + clean(s) + " ").includes(" " + clean(word) + " ")
const meat =
  /\b(chicken|meat|mutton|non veg|fish|prawn|egg[s]?|pork|beef|lamb|keema|seafood|omelette)\b/
const dairy = /\b(paneer|ghee|cream|malai|raita|milk|lassi|curd|yogh?urt|cheese|butter)\b/
const dessert =
  /\b(cake|pastry|brownie|ice cream|icecream|gulab jamun|rasgulla|rasmalai|halwa|kheer|jalebi|dessert|sundae|mousse|cheesecake|donut|doughnut|cookie|cookies|sweet|mithai|kulfi)\b/
const bread =
  /^(roti|chapati|chapathi|phulka|naan|kulcha|paratha|parantha|parontha|parotta|parotha|porotta|bhakri|roomali|rumali|bhatura|poori|puri|pav)$/
const nonMeal =
  /\b(cola|coke|pepsi|sprite|fanta|thums up|soda|water|juice|lemonade|shake|lassi|buttermilk|chaas|coffee|tea|raita|papad|papadum|salad|sauce|dip|chutney|pickle|achar|extra|cutlery|mayo|ketchup)\b/
const mainDish =
  /\b(thali|combo|meal|bowl|rice|biryani|pulao|curry|roll|wrap|burger|sandwich|dosa)\b/
const breadModifier =
  /^(plain|tawa|tava|tandoori|butter|ghee|garlic|cheese|crispy|soft|atta|wheat|whole|multi|multigrain|missi|makki|bajra|jowar|lachha|laccha|malabar|kerala|flaky|layered|triangle|square|ajwain|jeera|desi|oil|extra|single|pc|pcs|piece|pieces|pack|of|set|\d+)$/
const isBreadOnly = (name: string) => {
  const words = name.split(" ").filter(Boolean)
  return (
    words.some((w) => bread.test(w)) && words.every((w) => bread.test(w) || breadModifier.test(w))
  )
}
export const protein = (s: string) =>
  /\b(rajma|chana|chole|paneer|soya|tofu|chicken|dal|egg[s]?|fish|lentils|chickpeas)\b/.test(
    clean(s),
  )

export function isFavoriteDish(item: MealOption, p: Preferences) {
  return p.favoriteDishes.some(
    (f) => matchesEither(item.restaurant, f.restaurant) && matchesEither(item.name, f.dish),
  )
}

export function isPinned(item: MealOption, p: Preferences) {
  return (
    isFavoriteDish(item, p) && item.originalPrice !== undefined && item.originalPrice > item.price
  )
}

export function eligible(item: MealOption, p: Preferences, budget: number) {
  const name = clean(item.name)
  const restaurant = clean(item.restaurant)
  if (dessert.test(name) || isBreadOnly(name) || (nonMeal.test(name) && !mainDish.test(name)))
    return false
  if (item.distance !== undefined && item.distance > 7) return false
  if (p.blocked.some((b) => clean(b) === restaurant)) return false
  if (p.diet !== "No restriction" && (item.veg !== true || meat.test(name))) return false
  if (p.diet === "Vegan" && (!item.vegan || dairy.test(name))) return false
  return (
    item.price > 0 && item.price + p.buffer <= budget && !p.dislikes.some((d) => contains(name, d))
  )
}

export function withinPreference(item: MealOption, p: Preferences) {
  return p.target === 0 || item.price + p.buffer <= p.target
}

export function rank(
  options: MealOption[],
  p: Preferences,
  budget: number,
  ratings: Map<string, number>,
  meal?: MessMeal["meal"],
  goal = p.target,
) {
  const score = (item: MealOption) => {
    const total = item.price + p.buffer
    const fast = p.pack === "Exam Week"
    const light =
      (meal === "Breakfast" || meal === "Snacks") &&
      /\b(dosa|poha|sandwich|roll|idli|upma|paratha|toast)\b/.test(clean(item.name))
    const priceScore = goal > 0 ? -(Math.abs(total - goal) / goal) * 60 : -total / 1000
    return (
      (isPinned(item, p) ? 10000 : 0) +
      (p.target > 0 && total <= p.target ? 5000 : 0) +
      (ratings.get(item.id) ?? 0) * 500 +
      (light ? 20 : 0) +
      (protein(item.name) && p.pack === "High-Protein" ? 100 : 0) +
      (item.rating ?? 3) * 10 -
      (item.eta ?? 45) * (fast ? 3 : 0.2) +
      priceScore
    )
  }
  const base = options.filter((item) => eligible(item, p, budget) && ratings.get(item.id) !== -1)
  const floored =
    goal > 0
      ? base.filter((item) => isPinned(item, p) || (item.price + p.buffer) * 100 >= goal * 40)
      : base
  const pool = floored.length ? floored : base
  return pool.sort((a, b) => score(b) - score(a) || a.price - b.price || a.id.localeCompare(b.id))
}

export function conflict(row: MessMeal, p: Preferences, priorSkips: number) {
  const dish = row.dishes.join(", ")
  const normalized = clean(dish)
  const disliked = p.dislikes.find((d) => contains(dish, d))
  const dietConflict =
    p.diet !== "No restriction" &&
    (meat.test(normalized) || (p.diet === "Vegan" && dairy.test(normalized)))
  const weak = p.dislikes.find((d) =>
    clean(d)
      .split(" ")
      .some((part) => part.length >= 4 && contains(dish, part)),
  )
  if (dietConflict)
    return { priority: 3, reason: "May conflict with your " + p.diet.toLowerCase() + " diet." }
  if (!disliked && !weak) return
  if (priorSkips)
    return {
      priority: priorSkips > 1 ? 1 : 2,
      reason: "You chose the mess last time despite " + (disliked ?? weak) + ".",
    }
  if (disliked) return { priority: 3, reason: disliked + " is on your dislikes list." }
  return { priority: 2, reason: "Similar to " + weak + ", a dish you dislike." }
}

export interface Occasion extends MessMeal {
  slot: string
  date: string
  reason: string
  priority: number
  pick?: MealOption
}

export function ledger({ profile, history }: PlannerData) {
  const done = new Set<string>()
  const skips = new Map<string, number>()
  const ratings = new Map<string, number>()
  let spent = profile.prior
  for (const event of history) {
    if (event.kind === "rating") {
      ratings.set(event.id, event.value)
      continue
    }
    if (done.has(event.slot)) continue
    done.add(event.slot)
    if (event.kind === "spend") spent += event.amount
    else skips.set(event.dish, (skips.get(event.dish) ?? 0) + 1)
  }
  return { done, skips, ratings, spent, remaining: profile.budget - spent }
}

export function nearestMeal(minutes: number): MessMeal["meal"] {
  let best: MessMeal["meal"] = meals[0]
  let bestDiff = Infinity
  for (const meal of meals) {
    const diff = Math.abs(minutes - hours[meal] * 60)
    if (diff <= bestDiff) {
      bestDiff = diff
      best = meal
    }
  }
  return best
}

export function slotFor(placedAt: number, orderId: string, done: Set<string>) {
  const { date, minutes } = campusTime(new Date(placedAt))
  const base = date + "-" + nearestMeal(minutes)
  return done.has(base) ? date + "-Extra-" + orderId : base
}

export function plan(data: PlannerData, options: MealOption[], now: Date, account = ledger(data)) {
  const { profile, menu } = data
  const { spent, remaining, done, skips, ratings } = account
  const clock = campusTime(now)
  const rows = new Map(
    menu
      .filter((row) => row.dishes.length && !row.needs_review)
      .map((row) => [row.day + row.meal, row]),
  )
  const occasions: Occasion[] = []
  const cursor = new Date(clock.date + "T00:00:00Z")
  const month = cursor.getUTCMonth()
  while (cursor.getUTCMonth() === month) {
    const date = cursor.toISOString().slice(0, 10)
    const day = days[(cursor.getUTCDay() + 6) % 7]!
    for (const meal of meals) {
      const slot = date + "-" + meal
      if (done.has(slot) || (date === clock.date && hours[meal] * 60 <= clock.minutes)) continue
      const row = rows.get(day + meal)
      if (!row) continue
      const match = conflict(row, profile, skips.get(row.dishes.join(", ")) ?? 0)
      if (match) occasions.push({ ...row, ...match, date, slot })
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  let planned = 0
  let funded = 0
  let previousId: string | undefined
  const open = occasions.length
  const cap = open ? Math.floor(remaining / open) : Infinity
  const limit = profile.target > 0 ? Math.min(profile.target, cap) : cap
  const goal = Number.isFinite(limit) ? limit : profile.target
  const byMeal = new Map(
    meals.map((meal) => [meal, rank(options, profile, remaining, ratings, meal, goal)]),
  )
  const start = Number(clock.date.slice(-2))
  for (const priority of [3, 2, 1]) {
    const weeks = Map.groupBy(
      occasions.filter((o) => o.priority === priority),
      (o) => Math.floor((Number(o.date.slice(-2)) - start) / 7),
    )
    const groups = [...weeks.values()]
    const count = Math.max(0, ...groups.map((group) => group.length))
    for (let i = 0; i < count; i++) {
      for (const group of groups) {
        const occurrence = group[i]
        if (!occurrence) continue
        const fits = byMeal
          .get(occurrence.meal)!
          .filter((item) => item.price + profile.buffer <= remaining - planned)
        if (!fits.length) continue
        const top = fits[0]!
        let pick: MealOption
        if (isPinned(top, profile)) {
          pick = top
        } else {
          const preferred = fits.filter((item) => item.price + profile.buffer <= limit)
          const affordable =
            preferred.length || limit === cap
              ? preferred
              : fits.filter((item) => item.price + profile.buffer <= cap)
          const pool = affordable.length
            ? affordable
            : [fits.reduce((a, b) => (b.price < a.price ? b : a))]
          const window = pool.slice(0, Math.min(3, pool.length))
          const candidate = window[funded % window.length]!
          pick =
            window.length > 1 && candidate.id === previousId
              ? (window.find((item) => item.id !== previousId) ?? candidate)
              : candidate
        }
        occurrence.pick = pick
        previousId = pick.id
        planned += pick.price + profile.buffer
        funded++
      }
    }
  }
  const alternatives = (o?: Occasion) => {
    if (!o) return []
    const best = byMeal.get(o.meal)!.slice(0, 3)
    if (o.pick && !best.includes(o.pick)) return [o.pick, ...best.slice(0, 2)]
    return best
  }
  return {
    spent,
    remaining,
    planned,
    free: remaining - planned,
    funded,
    occasions,
    ratings,
    alternatives,
  }
}
export type Plan = ReturnType<typeof plan>

export interface RebalanceChange {
  slot: string
  date: string
  meal: MessMeal["meal"]
  from?: MealOption
  to: MealOption
}

export function rebalance(before: Plan, after: Plan, profile: Profile, amount: number) {
  const over = Math.max(0, amount - profile.target)
  const previous = new Map(before.occasions.map((o) => [o.slot, o.pick]))
  const changes: RebalanceChange[] = []
  for (const o of after.occasions) {
    if (!o.pick) continue
    const prev = previous.get(o.slot)
    if (o.pick.id !== prev?.id) {
      changes.push({ slot: o.slot, date: o.date, meal: o.meal, from: prev, to: o.pick })
      if (changes.length === 3) break
    }
  }
  const totals = changes.map((c) => c.to.price + profile.buffer)
  const range: [number, number] = totals.length
    ? [Math.min(...totals), Math.max(...totals)]
    : [0, 0]
  const short = after.occasions.filter((o) => !o.pick).length
  return { over, changes, range, short }
}
export type Rebalance = ReturnType<typeof rebalance>
