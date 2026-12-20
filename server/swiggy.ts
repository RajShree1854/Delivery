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
    const query =
      p.pack === "High-Protein"
        ? "paneer"
        : p.pack === "Exam Week"
          ? "rolls"
          : p.diet === "Vegetarian"
            ? "veg meals"
            : "meals"
    const result = restaurants.parse(await this.call("search_restaurants", { addressId, query }))
    const isBlocked = (name: string) => p.blocked.some((b) => clean(b) === clean(name))
    const isFavRestaurant = (name: string) =>
      p.favoriteDishes.some((f) => matchesEither(name, f.restaurant))
    const candidates = result.restaurants
      .filter(
        (r) =>
          r.availabilityStatus === "OPEN" &&
          r.id &&
          !isBlocked(r.name) &&
          (r.distanceKm === undefined || r.distanceKm <= 7),
      )
      .sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0))
    const open = [
      ...candidates.filter((r) => isFavRestaurant(r.name)),
      ...candidates.filter((r) => !isFavRestaurant(r.name)),
    ].slice(0, 4)
    const groups = await Promise.allSettled(
      open.map(async (r) => {
        const result = menu.parse(
          await this.call("get_restaurant_menu", { addressId, restaurantId: r.id }),
        )
        if (
          result.restaurant?.isOpen === false ||
          (result.restaurant?.id && result.restaurant.id !== r.id)
        )
          return []
        const dishes = result.categories.flatMap(
          (c) => c.items ?? c.subcategories?.flatMap((s) => s.items) ?? [],
        )
        return dishes
          .map((d) => listing(d, r))
          .filter((i): i is Listing => !!i && eligible(i, p, Math.min(budget, cartLimit)))
      }),
    )
    if (groups.length && groups.every((g) => g.status === "rejected")) throw groups[0]!.reason
    const listings = new Map(
      groups.flatMap((g) => (g.status === "fulfilled" ? g.value : [])).map((m) => [m.id, m]),
    )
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
