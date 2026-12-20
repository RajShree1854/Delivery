import { z } from "zod"

export const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const
export const meals = ["Breakfast", "Lunch", "Snacks", "Dinner"] as const
export const hours = { Breakfast: 8, Lunch: 13, Snacks: 17, Dinner: 20 }
export const packs = ["Balanced", "Exam Week", "High-Protein"] as const
export const diets = ["Vegetarian", "Vegan", "No restriction"] as const
export const cartLimit = 100000
export const uploaderReward = 5000
const maxAmount = 100000000
export const imageLimit = 8 * 1024 * 1024
const amount = z.int().min(0).max(maxAmount)
export const shortText = z.string().trim().min(1).max(180)
export const messSchema = z.object({
  day: z.enum(days),
  meal: z.enum(meals),
  dishes: z.array(shortText).max(20),
  needs_review: z.boolean(),
})
export const campusPublishSchema = z.object({
  college: shortText,
  hostel: shortText,
  menu: z
    .array(messSchema)
    .min(1)
    .max(28)
    .refine(
      (rows) => {
        const seen = new Set<string>()
        return rows.every((r) => {
          const k = r.day + "|" + r.meal
          if (seen.has(k)) return false
          seen.add(k)
          return true
        })
      },
      { message: "Duplicate meal slot in menu." },
    )
    .refine((rows) => rows.some((r) => r.dishes.length > 0), {
      message: "Menu must contain at least one dish.",
    }),
  uploadedBy: shortText,
})
export const campusMenuSchema = campusPublishSchema.extend({
  uploadedAt: z.int().nonnegative(),
})
export const favoriteDishSchema = z.object({
  restaurant: shortText,
  dish: shortText,
})
const preferences = z.object({
  diet: z.enum(diets),
  dislikes: z.array(shortText).max(40),
  target: amount,
  buffer: amount,
  pack: z.enum(packs),
  favoriteDishes: z.array(favoriteDishSchema).max(20).default([]),
  blocked: z.array(shortText).max(40).default([]),
})
export const profileSchema = preferences.extend({
  name: shortText,
  location: shortText,
  budget: amount,
  prior: amount,
})
const modeSchema = z.enum(["LIVE", "SIMULATED"])
export const searchSchema = z.object({
  mode: modeSchema,
  location: shortText,
  preferences,
  budget: amount,
})
export const cartSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("get") }),
  z.object({ action: z.literal("add"), id: shortText }),
  z.object({ action: z.literal("coupons") }),
  z.object({ action: z.literal("apply"), code: shortText }),
  z.object({ action: z.literal("clear"), confirmed: z.literal(true) }),
  z.object({
    action: z.literal("order"),
    confirmed: z.literal(true),
    quote: shortText,
    total: amount.positive().max(cartLimit),
    slot: shortText,
  }),
])
export const outsideOrderSchema = z.object({
  orderId: shortText,
  amount: amount.positive(),
  placedAt: z.int().nonnegative(),
  restaurant: z.string().trim().min(1).max(180).optional(),
  summary: z.string().trim().min(1).max(180).optional(),
})
export type OutsideOrder = z.infer<typeof outsideOrderSchema>

const historySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("spend"),
    slot: shortText,
    dish: shortText,
    amount: amount.positive(),
    orderId: shortText.optional(),
    outside: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("skip"), slot: shortText, dish: z.string().trim().min(1).max(3650) }),
  z.object({
    kind: z.literal("rating"),
    id: shortText,
    dish: shortText,
    value: z.union([z.literal(-1), z.literal(1), z.literal(0)]),
  }),
])
export const dataSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  profile: profileSchema,
  menu: z.array(messSchema).max(28),
  history: z.array(historySchema).max(5000),
  ignoredOrders: z.array(shortText).max(500).default([]),
  revision: z.int().nonnegative(),
})
export type MessMeal = z.infer<typeof messSchema>
export type FavoriteDish = z.infer<typeof favoriteDishSchema>
export type CampusPublish = z.infer<typeof campusPublishSchema>
export type CampusMenu = z.infer<typeof campusMenuSchema>
export type Profile = z.infer<typeof profileSchema>
export type Preferences = z.infer<typeof preferences>
export type PlannerData = z.infer<typeof dataSchema>
export type Action = z.infer<typeof historySchema>
export type Mode = z.infer<typeof modeSchema>
export type CartRequest = z.infer<typeof cartSchema>
export interface MealOption {
  id: string
  name: string
  restaurant: string
  price: number
  originalPrice?: number
  veg?: boolean
  vegan?: boolean
  eta?: number
  distance?: number
  rating?: number
  image?: string
}
export interface Address {
  id: string
  addressLine: string
  addressCategory?: string
}
export interface Status {
  mode: Mode
  address?: Address
  vision: boolean
}
export interface Cart {
  items: { id: string; name: string; quantity: number; details: string[] }[]
  restaurant?: string
  subtotal: number
  taxes: number
  delivery: number
  discount: number
  total: number
  quote?: string
  blocked?: string
}
export interface CartResponse {
  cart?: Cart
  coupons?: string[]
  orderId?: string
  total?: number
}
export interface CampusHostel {
  hostel: string
  hasMenu: boolean
  updatedAt?: number
}
export interface CampusCollege {
  college: string
  hostels: CampusHostel[]
}
export interface CampusReward {
  amount: number
  simulated: true
}
export interface CampusPublishResponse {
  menu: CampusMenu
  reward?: CampusReward
}

export function paise(value: string) {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) return NaN
  const n = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"))
  return n <= maxAmount ? n : NaN
}

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})
export function money(value: number) {
  return rupees.format(value / 100)
}
