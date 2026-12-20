import { test } from "node:test"
import assert from "node:assert/strict"
import {
  campusTime,
  conflict,
  eligible,
  isPinned,
  ledger,
  plan,
  rank,
  rebalance,
  slotFor,
  withinPreference,
} from "../shared/planner.js"
import { days, paise, type MealOption, type PlannerData } from "../shared/model.js"
import { parseOrders } from "../server/orders.js"
import { parseMenu } from "../server/vision.js"

const data: PlannerData = {
  month: "2026-12",
  revision: 0,
  history: [],
  ignoredOrders: [],
  profile: {
    name: "Student",
    location: "Campus",
    budget: 50000,
    prior: 10000,
    buffer: 1000,
    diet: "Vegetarian",
    pack: "Balanced",
    target: 15000,
    dislikes: ["Lauki", "Paneer Masala"],
    favoriteDishes: [],
    blocked: [],
  },
  menu: days.map((day) => ({ day, meal: "Lunch", dishes: ["Lauki", "Dal"], needs_review: false })),
}
const now = new Date("2026-12-05T02:00:00Z")
const meal: MealOption = {
  id: "1",
  name: "Thali",
  restaurant: "Cafe",
  price: 9000,
  veg: true,
  eta: 20,
  rating: 5,
}
test("money stays exact down to one paise", () => {
  assert.equal(paise("99.09"), 9909)
  assert.equal(paise("0.1"), 10)
  for (const invalid of ["-1", "1e3", "1.234", "", "Infinity", "1000001"])
    assert(Number.isNaN(paise(invalid)))
})
test("one allocation per week precedes a second and never exceeds the remaining cap", () => {
  const result = plan(data, [meal], now)
  assert.deepEqual(
    result.occasions.filter((o) => o.pick).map((o) => o.date),
    ["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26"],
  )
  assert.equal(result.planned, 40000)
  for (let budget = 0; budget < 140000; budget += 1149) {
    const p = plan(
      { ...data, profile: { ...data.profile, budget } },
      [meal, { ...meal, price: 10909 }],
      now,
    )
    assert(p.planned <= Math.max(0, p.remaining))
    assert.equal(p.free, budget - p.spent - p.planned)
    assert.equal(
      p.planned,
      p.occasions.reduce((s, o) => s + (o.pick ? o.pick.price + data.profile.buffer : 0), 0),
    )
  }
})
test("past meals, incomplete extractions and repeated purchases cannot receive allocations", () => {
  const spend = { kind: "spend", slot: "2026-12-05-Lunch", amount: 9393, dish: "Thali" } as const
  const p = plan({ ...data, history: [spend, spend] }, [meal], now)
  assert.equal(p.spent, 19393)
  assert.equal(p.occasions[0]?.date, "2026-12-06")
  assert.equal(
    plan({ ...data, menu: data.menu.map((m) => ({ ...m, needs_review: true })) }, [meal], now)
      .occasions.length,
    0,
  )
  assert.equal(plan(data, [meal], new Date("2026-12-31T10:00:00Z")).occasions.length, 0)
  assert.equal(campusTime(new Date("2026-12-31T18:30:00Z")).date, "2027-01-01")
})
test("explicit preferences, dietary exclusions and feedback change priorities", () => {
  const row = data.menu[0]!
  assert.equal(conflict(row, data.profile, 0)?.priority, 3)
  assert.equal(conflict(row, data.profile, 1)?.priority, 2)
  assert.equal(conflict({ ...row, dishes: ["Paneer curry"] }, data.profile, 0)?.priority, 2)
  assert.equal(conflict({ ...row, dishes: ["Fish"] }, data.profile, 2)?.priority, 3)
  for (const item of [
    { ...meal, veg: undefined },
    { ...meal, name: "Chicken" },
    { ...meal, name: "Lauki fry" },
  ])
    assert(!eligible(item, data.profile, 99999))
  assert(!eligible(meal, { ...data.profile, diet: "Vegan" }, 99999))
  const dishes = [
    meal,
    { ...meal, id: "2", name: "Roll", rating: 4, eta: 9 },
    { ...meal, id: "3", name: "Dal", rating: 4 },
  ]
  const ranked = (pack: PlannerData["profile"]["pack"]) =>
    rank(dishes, { ...data.profile, pack }, 20000, new Map())[0]?.name
  assert.equal(ranked("Balanced"), "Thali")
  assert.equal(ranked("Exam Week"), "Roll")
  assert.equal(ranked("High-Protein"), "Dal")
  assert.deepEqual(
    rank(
      dishes,
      data.profile,
      20000,
      new Map([
        ["1", -1],
        ["3", 1],
      ]),
    ).map((i) => i.id),
    ["3", "2"],
  )
})
test("Gemini output requires valid unique meals and flags empty cells", () => {
  const response = (rows: unknown) => ({
    steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(rows) }] }],
  })
  assert.throws(() => parseMenu(response([])))
  assert.throws(() => parseMenu(response([data.menu[0], data.menu[0]])))
  assert.equal(
    parseMenu(response([data.menu[0], { ...data.menu[1], dishes: [] }]))[1]?.needs_review,
    true,
  )
})
test("desserts, standalone breads and blocked restaurants are excluded; discounted favorites pin within budget", () => {
  assert(
    !eligible(
      { ...meal, name: "Chocolate Cake" },
      { ...data.profile, diet: "No restriction" },
      99999,
    ),
  )
  assert(!eligible({ ...meal, name: "Gulab Jamun" }, data.profile, 99999))
  assert(!eligible({ ...meal, name: "Plain Paratha" }, data.profile, 99999))
  assert(!eligible({ ...meal, name: "Tava Roti" }, data.profile, 99999))
  assert(!eligible({ ...meal, name: "Butter Garlic Naan (2 Pcs)" }, data.profile, 99999))
  assert(eligible({ ...meal, name: "Aloo Paratha" }, data.profile, 99999))
  assert(eligible({ ...meal, name: "Dal Fry with 2 Tawa Roti" }, data.profile, 99999))
  assert(eligible({ ...meal, distance: 7 }, data.profile, 99999))
  assert(!eligible({ ...meal, distance: 7.1 }, data.profile, 99999))
  assert(!eligible(meal, { ...data.profile, blocked: ["cafe"] }, 99999))
  const cheap: MealOption = {
    id: "cheap",
    name: "Dal Rice",
    restaurant: "Bistro",
    price: 12000,
    veg: true,
    rating: 4.8,
  }
  const fav: MealOption = {
    id: "fav",
    name: "Babycorn Chilli",
    restaurant: "The Garden of Spice",
    price: 13100,
    originalPrice: 15100,
    veg: true,
    rating: 4.2,
  }
  const prefs = {
    ...data.profile,
    target: 12500,
    favoriteDishes: [{ restaurant: "The Garden of Spice", dish: "Babycorn Chilli" }],
  }
  assert.equal(isPinned(fav, prefs), true)
  assert.equal(rank([cheap, fav], prefs, 50000, new Map())[0]?.id, "fav")
  const nonDiscounted = { ...fav, originalPrice: undefined }
  assert.equal(isPinned(nonDiscounted, prefs), false)
  assert.equal(rank([cheap, nonDiscounted], prefs, 50000, new Map())[0]?.id, "cheap")
  assert.deepEqual(
    rank([cheap, fav], prefs, 13500, new Map()).map((m) => m.id),
    ["cheap"],
  )
})
test("outside slots, affordability cap, rebalance and parseOrders work reliably", () => {
  const dinnerTime = Date.parse("2026-12-19T21:40:00+05:30")
  const breakfastTime = Date.parse("2026-12-19T08:10:00+05:30")
  const done = new Set(["2026-12-19-Dinner"])
  assert.equal(slotFor(dinnerTime, "ORD1", new Set()), "2026-12-19-Dinner")
  assert.equal(slotFor(breakfastTime, "ORD2", new Set()), "2026-12-19-Breakfast")
  const extraSlot = slotFor(dinnerTime, "ORD3", done)
  assert.equal(extraSlot, "2026-12-19-Extra-ORD3")
  const baseLedger = ledger({
    ...data,
    history: [
      { kind: "spend", slot: "2026-12-19-Dinner", dish: "Thali", amount: 10000, orderId: "A" },
      {
        kind: "spend",
        slot: extraSlot,
        dish: "Biryani",
        amount: 20000,
        orderId: "ORD3",
        outside: true,
      },
    ],
  })
  assert.equal(baseLedger.remaining, 50000 - 10000 - 10000 - 20000)

  const pricey: MealOption = {
    id: "p",
    name: "Thali",
    restaurant: "Cafe",
    price: 14000,
    veg: true,
    rating: 4.9,
  }
  const cheaper: MealOption = {
    id: "c",
    name: "Khichdi Bowl",
    restaurant: "Kitchen",
    price: 9000,
    veg: true,
    rating: 4.0,
  }
  const ampleData: PlannerData = {
    ...data,
    profile: { ...data.profile, budget: 900000, prior: 0, buffer: 1000, target: 15000 },
  }
  const before = plan(ampleData, [pricey, cheaper], now)
  assert.equal(before.occasions[0]?.pick?.id, "p")
  const tightData: PlannerData = {
    ...ampleData,
    profile: { ...ampleData.profile, budget: 350000, prior: 40000 },
  }
  const after = plan(tightData, [pricey, cheaper], now)
  const cap = Math.floor(after.remaining / after.occasions.length)
  for (const o of after.occasions) {
    if (o.pick) assert(o.pick.price + tightData.profile.buffer <= cap)
  }
  const summary = rebalance(before, after, tightData.profile, 40000)
  assert.equal(summary.over, 25000)
  assert(summary.changes.length > 0)

  const orders = parseOrders(
    {
      orders: [
        {
          orderId: "1",
          totalAmount: 400,
          createdAt: "2026-12-19T21:40:00+05:30",
          status: "DELIVERED",
        },
        {
          orderId: "2",
          totalAmount: 300,
          createdAt: "2026-12-19T21:40:00+05:30",
          status: "CANCELLED",
        },
        { orderId: "3", totalAmount: "bad", createdAt: "2026-12-19T21:40:00+05:30" },
        { orderId: "4", totalAmount: 200, createdAt: "2026-11-30T21:40:00+05:30" },
      ],
    },
    now,
  )
  assert.deepEqual(
    orders.map((o) => o.orderId),
    ["1"],
  )
})

test("preferred price tiering, cap fallback, target 0 and pick variety work reliably", () => {
  const inTarget: MealOption = {
    id: "in",
    name: "Dal Khichdi",
    restaurant: "Home",
    price: 11000,
    veg: true,
    rating: 3.6,
  }
  const overTarget: MealOption = {
    id: "over",
    name: "Deluxe Thali",
    restaurant: "Royal",
    price: 16000,
    veg: true,
    rating: 5,
  }
  const prefs = { ...data.profile, target: 12000, buffer: 1000 }
  assert.equal(withinPreference(inTarget, prefs), true)
  assert.equal(withinPreference(overTarget, prefs), false)
  assert.equal(withinPreference(overTarget, { ...prefs, target: 0 }), true)
  assert.deepEqual(
    rank([overTarget, inTarget], prefs, 50000, new Map()).map((m) => m.id),
    ["in", "over"],
  )
  assert.deepEqual(
    rank([overTarget, inTarget], { ...prefs, target: 0 }, 50000, new Map()).map((m) => m.id),
    ["over", "in"],
  )

  const twoDayData: PlannerData = {
    ...data,
    profile: { ...data.profile, budget: 32000, prior: 0, buffer: 1000, target: 10000 },
    menu: [
      { day: "Saturday", meal: "Lunch", dishes: ["Lauki"], needs_review: false },
      { day: "Sunday", meal: "Lunch", dishes: ["Lauki"], needs_review: false },
    ],
  }
  const twoDayNow = new Date("2026-12-26T02:00:00Z")
  const mid: MealOption = {
    id: "mid",
    name: "Veg Pulao",
    restaurant: "Kitchen",
    price: 14000,
    veg: true,
    rating: 4.5,
  }
  const high: MealOption = {
    id: "high",
    name: "Paneer Combo",
    restaurant: "Grill",
    price: 18000,
    veg: true,
    rating: 5,
  }
  const fallbackCap = plan(twoDayData, [high, mid], twoDayNow)
  assert.equal(fallbackCap.occasions[0]?.pick?.id, "mid")
  assert.equal(fallbackCap.occasions[1]?.pick?.id, "mid")

  const fallbackCheapest = plan(
    { ...twoDayData, profile: { ...twoDayData.profile, budget: 25000, target: 10000 } },
    [high, mid],
    twoDayNow,
  )
  assert.equal(fallbackCheapest.occasions[0]?.pick?.id, "mid")
  assert.equal(fallbackCheapest.occasions[1]?.pick, undefined)

  const highTarget = plan(
    { ...twoDayData, profile: { ...twoDayData.profile, budget: 32000, target: 30000 } },
    [high, mid],
    twoDayNow,
  )
  const cap = Math.floor(highTarget.remaining / highTarget.occasions.length)
  for (const o of highTarget.occasions) {
    if (o.pick) assert(o.pick.price + twoDayData.profile.buffer <= cap)
  }

  const altA: MealOption = {
    id: "a",
    name: "Khichdi",
    restaurant: "Cafe A",
    price: 9000,
    veg: true,
    rating: 4.6,
  }
  const altB: MealOption = {
    id: "b",
    name: "Rajma Rice",
    restaurant: "Cafe B",
    price: 9500,
    veg: true,
    rating: 4.5,
  }
  const varied = plan(
    {
      ...twoDayData,
      profile: { ...twoDayData.profile, budget: 50000, prior: 0, buffer: 1000, target: 15000 },
      menu: [
        ...twoDayData.menu,
        { day: "Monday", meal: "Lunch", dishes: ["Lauki"], needs_review: false },
      ],
    },
    [altA, altB],
    twoDayNow,
  )
  const picks = varied.occasions.filter((o) => o.pick).map((o) => o.pick!.id)
  assert.equal(picks.length, 3)
  assert.notEqual(picks[0], picks[1])
  assert.notEqual(picks[1], picks[2])
})

test("non-meal filtering, target closeness ranking, 40% floor and cap goal work reliably", () => {
  const prefs = {
    ...data.profile,
    diet: "No restriction" as const,
    dislikes: [],
    target: 20000,
    buffer: 2000,
  }
  const pool: MealOption[] = [
    { id: "water", name: "Mineral Water", restaurant: "Cafe", price: 2000, rating: 4.5 },
    { id: "papad", name: "Papad", restaurant: "Cafe", price: 3000, rating: 4.5 },
    { id: "raita", name: "Raita", restaurant: "Cafe", price: 5000, rating: 4.5 },
    { id: "coke", name: "Coke Zero", restaurant: "Cafe", price: 6667, rating: 4.5 },
    { id: "parantha", name: "Tawa Ajwain Parantha", restaurant: "Cafe", price: 6500, rating: 4.5 },
    { id: "bowl", name: "Dal Makhani Rice Bowl", restaurant: "Cafe", price: 15000, rating: 4.2 },
    { id: "thali", name: "Veg Thali", restaurant: "Cafe", price: 18000, rating: 4.2 },
  ]
  assert.deepEqual(
    rank(pool, prefs, 50000, new Map()).map((m) => m.id),
    ["thali", "bowl"],
  )

  const meal175: MealOption = {
    id: "m175",
    name: "Paneer Curry Bowl",
    restaurant: "Cafe",
    price: 17500,
    rating: 4.2,
  }
  const meal70: MealOption = {
    id: "m70",
    name: "Simple Rice Bowl",
    restaurant: "Cafe",
    price: 7000,
    rating: 4.2,
  }
  assert.deepEqual(
    rank([meal70, meal175], prefs, 50000, new Map()).map((m) => m.id),
    ["m175", "m70"],
  )

  const cheapOnly: MealOption = {
    id: "cheap",
    name: "Mini Rice Bowl",
    restaurant: "Cafe",
    price: 4000,
    rating: 4.0,
  }
  assert.deepEqual(
    rank([cheapOnly], prefs, 50000, new Map()).map((m) => m.id),
    ["cheap"],
  )

  const capData: PlannerData = {
    ...data,
    profile: { ...prefs, dislikes: ["Lauki"], budget: 24000, prior: 0, buffer: 2000, target: 20000 },
    menu: [
      { day: "Saturday", meal: "Lunch", dishes: ["Lauki"], needs_review: false },
      { day: "Sunday", meal: "Lunch", dishes: ["Lauki"], needs_review: false },
    ],
  }
  const capNow = new Date("2026-12-26T02:00:00Z")
  const nearCap: MealOption = {
    id: "nearCap",
    name: "Rajma Rice Bowl",
    restaurant: "Cafe",
    price: 9000,
    rating: 4.0,
  }
  const nearTarget: MealOption = {
    id: "nearTarget",
    name: "Deluxe Veg Thali",
    restaurant: "Cafe",
    price: 18000,
    rating: 4.8,
  }
  const capPlan = plan(capData, [nearTarget, nearCap], capNow)
  assert.equal(capPlan.occasions[0]?.pick?.id, "nearCap")
  assert.equal(capPlan.alternatives(capPlan.occasions[0])[0]?.id, "nearCap")

  const saladCombo: MealOption = {
    id: "saladCombo",
    name: "Salad Bowl Combo",
    restaurant: "Cafe",
    price: 16000,
    rating: 4.2,
  }
  assert.equal(eligible(saladCombo, prefs, 50000), true)
})
