import {
  uploaderReward,
  type CampusCollege,
  type CampusMenu,
  type CampusPublish,
  type CampusPublishResponse,
  type MessMeal,
} from "../shared/model.js"
import { campusTime, sampleMenu, splitDishes } from "../shared/planner.js"
import { Problem } from "./errors.js"

const seedColleges: readonly [string, readonly string[]][] = [
  ["Demo College", ["Hostel 4", "Hostel 2"]],
  ["Metro Institute", ["Hostel A", "Hostel B"]],
]

const menuKey = (college: string, hostel: string) => college + "|" + hostel
const monthKey = (now = new Date()) => campusTime(now).date.slice(0, 7)

function customizeMenu(overrides: Record<string, string>): MessMeal[] {
  return sampleMenu().map((entry) => {
    const custom = overrides[entry.day + "|" + entry.meal]
    return custom ? { ...entry, dishes: splitDishes(custom) } : entry
  })
}

export class CampusStore {
  private readonly directory = new Map<string, Set<string>>()
  private readonly menus = new Map<string, CampusMenu>()
  private readonly claims = new Map<string, true>()

  constructor(now = new Date()) {
    for (const [college, hostels] of seedColleges) {
      this.directory.set(college, new Set(hostels))
    }
    this.seed(
      "Demo College",
      "Hostel 4",
      "Rohan",
      now.getTime() - 3600000,
      monthKey(now),
      customizeMenu({
        "Monday|Breakfast": "Aloo Paratha, Curd, Tea",
        "Tuesday|Lunch": "Kadhi Pakora, Rice, Roti",
        "Wednesday|Dinner": "Egg Curry, Paneer Tikka, Roti",
        "Friday|Snacks": "Vada Pav, Tea",
        "Saturday|Dinner": "Masala Dosa, Chutney",
      }),
    )
    this.seed(
      "Metro Institute",
      "Hostel A",
      "Priya",
      now.getTime() - 10800000,
      monthKey(now),
      customizeMenu({
        "Monday|Lunch": "Chole Bhature, Lassi",
        "Tuesday|Breakfast": "Methi Paratha, Curd, Tea",
        "Thursday|Dinner": "Matar Paneer, Jeera Rice, Roti",
        "Friday|Lunch": "Sambar Rice, Papad",
        "Sunday|Snacks": "Pav Bhaji, Tea",
      }),
    )
  }

  private seed(
    college: string,
    hostel: string,
    uploadedBy: string,
    uploadedAt: number,
    month: string,
    menu: MessMeal[],
  ) {
    const key = menuKey(college, hostel)
    this.menus.set(key, { college, hostel, menu, uploadedBy, uploadedAt })
    this.claims.set(key + "|" + month, true)
  }

  list(): { colleges: CampusCollege[] } {
    const colleges: CampusCollege[] = []
    for (const [college, hostels] of this.directory) {
      colleges.push({
        college,
        hostels: [...hostels].map((hostel) => {
          const entry = this.menus.get(menuKey(college, hostel))
          return entry
            ? { hostel, hasMenu: true, updatedAt: entry.uploadedAt }
            : { hostel, hasMenu: false }
        }),
      })
    }
    return { colleges }
  }

  get(college: string, hostel: string): CampusMenu {
    const entry = this.menus.get(menuKey(college, hostel))
    if (!entry) {
      throw new Problem(404, "No menu shared for this hostel yet. Be the first to upload.")
    }
    return entry
  }

  publish(input: CampusPublish, now = new Date()): CampusPublishResponse {
    const { college, hostel, menu, uploadedBy } = input
    let hostels = this.directory.get(college)
    if (!hostels) {
      hostels = new Set()
      this.directory.set(college, hostels)
    }
    hostels.add(hostel)
    const entry: CampusMenu = {
      college,
      hostel,
      menu,
      uploadedBy,
      uploadedAt: now.getTime(),
    }
    const key = menuKey(college, hostel)
    this.menus.set(key, entry)
    const claimKey = key + "|" + monthKey(now)
    if (this.claims.has(claimKey)) {
      return { menu: entry }
    }
    this.claims.set(claimKey, true)
    return {
      menu: entry,
      reward: { amount: uploaderReward, simulated: true },
    }
  }
}
