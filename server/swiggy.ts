import { z } from "zod"
import {
  cartLimit,
  paise,
  shortText,
  type Address,
  type CartRequest,
  type CartResponse,
  type MealOption,
  type Preferences,
} from "../shared/model.js"
import { clean, eligible, matchesEither } from "../shared/planner.js"
import { checkout, type Basket } from "./checkout.js"
import type { FoodAdapter } from "./commerce.js"
import type { Call } from "./mcp.js"

const maxQueries = 3
const maxRestaurants = 8
const menuConcurrency = 4
const menuBudgetMs = 18000

const addressResult = z.object({
  addresses: z.array(
    z.object({
      id: shortText,
      addressLine: z.string().min(1),
      addressCategory: z.string().optional(),
    }),
  ),
  pagination: z.object({ hasMore: z.boolean() }).optional(),
})
const restaurants = z.object({
  restaurants: z.array(
    z.object({
      id: shortText.optional(),
      name: shortText,
      availabilityStatus: z.string().optional(),
      avgRating: z.number().optional(),
      distanceKm: z.number().optional(),
      deliveryTimeMinutes: z.number().optional(),
    }),
  ),
})
const item = z.object({
  id: shortText.optional(),
  menu_item_id: shortText.optional(),
  name: shortText,
  price: z.number().optional(),
  inStock: z.union([z.number(), z.boolean()]).optional(),
  isVeg: z.boolean().optional(),
  hasVariants: z.boolean().optional(),
  variations: z.array(z.unknown()).nullish(),
  variantsV2: z.array(z.unknown()).nullish(),
  addons: z.array(z.object({ minAddons: z.number().optional() })).nullish(),
  imageUrl: z.string().optional(),
  rating: z.union([z.string(), z.number()]).optional(),
})
const items = z.array(item)
const category = z.object({
  items: items.optional(),
  subcategories: z.array(z.object({ items })).optional(),
})
const menu = z.object({
  categories: z.array(category),
  restaurant: z.object({ id: shortText.optional(), isOpen: z.boolean().optional() }).optional(),
})
const snapshot = z.object({ items })
type Restaurant = z.infer<typeof restaurants>["restaurants"][number]
export interface Listing extends MealOption {
  restaurantId: string
  itemId: string
}

function listing(dish: z.infer<typeof item>, restaurant: Restaurant): Listing | undefined {
  const itemId = dish.menu_item_id ?? dish.id
  const restaurantId = restaurant.id
  if (!itemId || !restaurantId || !dish.price || !(dish.inStock === true || dish.inStock === 1))
    return
  if (
    dish.hasVariants ||
    dish.variations?.length ||
    dish.variantsV2?.length ||
    dish.addons?.some((a) => a.minAddons)
  )
    return
  const price = paise(String(dish.price))
  if (!Number.isFinite(price) || price <= 0 || price > cartLimit) return
  const rating = Number(dish.rating) || restaurant.avgRating
  return {
    id: restaurantId + "." + itemId,
    itemId,
    restaurantId,
    restaurant: restaurant.name,
    name: dish.name,
    price,
    veg: dish.isVeg,
    eta: restaurant.deliveryTimeMinutes,
    distance: restaurant.distanceKm,
    rating: rating && rating <= 5 ? rating : undefined,
    image: dish.imageUrl?.match(/^https:\/\/(?:[\w-]+\.)*swiggy\.com\//i)?.input,
  }
}

export class SwiggyFood implements FoodAdapter {
  constructor(
    private call: Call,
    private basket: Basket,
  ) {}
  async addresses(page: number) {
    const data = addressResult.parse(await this.call("get_addresses", { page }))
    const addresses: Address[] = data.addresses
    return { addresses, more: data.pagination?.hasMore ?? false }
  }
  async searchMeals(addressId: string, p: Preferences, budget: number) {
    const started = Date.now()
    const queries = (
      p.pack === "High-Protein"
        ? ["paneer", "dal", "thali"]
        : p.pack === "Exam Week"
          ? ["rolls", "sandwich", "combo"]
          : p.diet === "Vegetarian"
            ? ["veg meals", "thali", "combo"]
            : ["meals", "thali", "combo"]
    ).slice(0, maxQueries)
    const searchResults = await Promise.allSettled(
      queries.map(async (query) =>
        restaurants.parse(await this.call("search_restaurants", { addressId, query })),
      ),
    )
    const fulfilled = searchResults.filter((r) => r.status === "fulfilled")
    if (!fulfilled.length) {
      const firstRejected = searchResults.find((r) => r.status === "rejected")
      throw firstRejected!.reason
    }
    const merged = new Map<string, Restaurant>()
    for (const entry of fulfilled) {
      for (const r of entry.value.restaurants) {
        if (r.id && !merged.has(r.id)) merged.set(r.id, r)
      }
    }
    const isBlocked = (name: string) => p.blocked.some((b) => clean(b) === clean(name))
    const isFavRestaurant = (name: string) =>
      p.favoriteDishes.some((f) => matchesEither(name, f.restaurant))
    const restaurantScore = (r: Restaurant) =>
      (r.avgRating ?? 3.5) * 10 - (r.deliveryTimeMinutes ?? 45) * 0.3 - (r.distanceKm ?? 3) * 2
    const candidates = [...merged.values()]
      .filter(
        (r) =>
          r.availabilityStatus === "OPEN" &&
          r.id &&
          !isBlocked(r.name) &&
          (r.distanceKm === undefined || r.distanceKm <= 7) &&
          (r.avgRating === undefined || r.avgRating >= 3.5),
      )
      .sort((a, b) => restaurantScore(b) - restaurantScore(a))
    const open = [
      ...candidates.filter((r) => isFavRestaurant(r.name)),
      ...candidates.filter((r) => !isFavRestaurant(r.name)),
    ].slice(0, maxRestaurants)
    const listings = new Map<string, Listing>()
    let next = 0
    let attempted = 0
    let failed = 0
    let firstError: unknown
    const maxPrice = Math.min(budget, cartLimit)
    const worker = async () => {
      while (next < open.length && Date.now() - started < menuBudgetMs) {
        const r = open[next++]!
        attempted++
        try {
          const data = menu.parse(
            await this.call("get_restaurant_menu", { addressId, restaurantId: r.id }),
          )
          if (
            data.restaurant?.isOpen === false ||
            (data.restaurant?.id && data.restaurant.id !== r.id)
          )
            continue
          const dishes = data.categories.flatMap(
            (c) => c.items ?? c.subcategories?.flatMap((s) => s.items) ?? [],
          )
          for (const d of dishes) {
            const candidate = listing(d, r)
            if (candidate && eligible(candidate, p, maxPrice)) listings.set(candidate.id, candidate)
          }
        } catch (error) {
          if (failed === 0) firstError = error
          failed++
        }
      }
    }
    const workers = Math.min(menuConcurrency, open.length)
    await Promise.all(Array.from({ length: workers }, worker))
    if (attempted > 0 && failed === attempted) throw firstError
    this.basket.listings = listings
    return [...listings.values()]
  }
  async cart(addressId: string, request: CartRequest): Promise<CartResponse> {
    return checkout(this.call, this.basket, addressId, request, async (selected) => {
      const data = snapshot.parse(
        await this.call("search_menu", {
          addressId,
          query: selected.name,
          restaurantIdOfAddedItem: selected.restaurantId,
        }),
      )
      const match = data.items.find((i) => (i.menu_item_id ?? i.id) === selected.itemId)
      const current =
        match && listing(match, { id: selected.restaurantId, name: selected.restaurant })
      return (
        !!current &&
        current.price === selected.price &&
        current.name === selected.name &&
        current.veg === selected.veg
      )
    })
  }
}
