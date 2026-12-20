import type {
  MealOption,
  Preferences,
  Address,
  CartRequest,
  CartResponse,
} from "../shared/model.js"
import { eligible } from "../shared/planner.js"

export interface CommerceAdapter {
  searchMeals(location: string, preferences: Preferences, budget: number): Promise<MealOption[]>
}
export interface FoodAdapter extends CommerceAdapter {
  addresses(page: number): Promise<{ addresses: Address[]; more: boolean }>
  cart(addressId: string, request: CartRequest): Promise<CartResponse>
}

const menu: MealOption[] = [
  {
    id: "paneer",
    name: "Paneer Tikka Bowl",
    restaurant: "The Bowl Company",
    price: 11900,
    eta: 25,
    rating: 4.8,
  },
  {
    id: "roll",
    name: "Aloo Kathi Roll",
    restaurant: "Rolls Mania",
    price: 8900,
    originalPrice: 9900,
    eta: 18,
    rating: 4.3,
    vegan: true,
  },
  {
    id: "biryani",
    name: "Veg Dum Biryani",
    restaurant: "Biryani Blues",
    price: 10900,
    originalPrice: 12900,
    eta: 28,
    rating: 4.6,
  },
  {
    id: "babycorn",
    name: "Babycorn Chilli",
    restaurant: "The Garden of Spice",
    price: 13100,
    originalPrice: 15100,
    eta: 24,
    rating: 4.5,
    image: "/chole.webp",
  },
  {
    id: "rajma",
    name: "Rajma Chawal",
    restaurant: "Ghar Ka Khana",
    price: 9900,
    eta: 35,
    rating: 4.2,
    vegan: true,
  },
  {
    id: "dosa",
    name: "Masala Dosa",
    restaurant: "Dosa Express",
    price: 7900,
    eta: 16,
    rating: 3.9,
    vegan: true,
  },
  {
    id: "chole",
    name: "Chole Bhature",
    restaurant: "Punjabi Tadka",
    price: 11500,
    eta: 32,
    rating: 4.1,
  },
]

export const simulated: CommerceAdapter = {
  async searchMeals(location, preferences, budget) {
    if (!location.trim()) return []
    return menu
      .map((item) => ({ ...item, veg: true, image: item.image ?? "/" + item.id + ".webp" }))
      .filter((item) => eligible(item, preferences, budget))
  },
}
