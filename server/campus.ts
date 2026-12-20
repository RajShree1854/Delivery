import {
  uploaderReward,
  type CampusCollege,
  type CampusMenu,
  type CampusPublish,
  type CampusPublishResponse,
} from "../shared/model.js"
import { campusTime, sampleMenu } from "../shared/planner.js"
import { Problem } from "./errors.js"

const seedColleges: readonly [string, readonly string[]][] = [
  ["Demo College", ["Hostel 4", "Hostel 2"]],
  ["Metro Institute", ["Hostel A", "Hostel B"]],
]

const menuKey = (college: string, hostel: string) => college + "|" + hostel
const monthKey = (now = new Date()) => campusTime(now).date.slice(0, 7)

export class CampusStore {
  private readonly directory = new Map<string, Set<string>>()
  private readonly menus = new Map<string, CampusMenu>()
  private readonly claims = new Map<string, true>()

  constructor(now = new Date()) {
    for (const [college, hostels] of seedColleges) {
      this.directory.set(college, new Set(hostels))
    }
    const seededCollege = "Demo College"
    const seededHostel = "Hostel 4"
    const key = menuKey(seededCollege, seededHostel)
    this.menus.set(key, {
      college: seededCollege,
      hostel: seededHostel,
      menu: sampleMenu(),
      uploadedBy: "Rohan",
      uploadedAt: now.getTime() - 3600000,
    })
    this.claims.set(key + "|" + monthKey(now), true)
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
