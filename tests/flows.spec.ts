import { test, expect } from "@playwright/test"

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-18T04:00:00.000Z"))
})

test("dashboard and mobile layout", async ({ page }, info) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/")
  await expect(page.getByRole("button", { name: "Simulated", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Connect Swiggy" })).toBeEnabled()
  await expect(page.locator(".pick")).toHaveCount(3)
  for (const width of [1440, 1000, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: info.outputPath("screen-" + width + ".png"), fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  expect(errors).toEqual([])
})

test("meal packs, purchase confirmation, exact spending, undo, dislike and skip", async ({
  page,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await page.goto("/")
  await expect(page.locator(".ring strong")).toHaveText("₹2,150")
  await button("Exam Week").click()
  await expect(page.locator(".pick h3").first()).toHaveText("Masala Dosa")
  await button("High-Protein").click()
  await expect(page.locator(".pick h3")).toHaveText([
    "Paneer Tikka Bowl",
    "Rajma Chawal",
    "Chole Bhature",
  ])
  await button("Balanced").click()
  await button("View Paneer Tikka Bowl").click()
  await expect(button("Simulate purchase")).toBeDisabled()
  await page.getByLabel("Final simulated total").fill("127.53")
  await page.getByRole("checkbox", { name: /I confirm/ }).check()
  await button("Simulate purchase").click()
  await expect(page.locator(".ring strong")).toHaveText("₹2,022.47")
  await page.reload()
  await expect(page.locator(".ring strong")).toHaveText("₹2,022.47")
  await button("Spending").click()
  await expect(page.getByText(/Simulated purchase/)).toBeVisible()
  await button("Undo last change").click()
  await expect(page.locator(".ring strong")).toHaveText("₹2,150")
  await button("Overview").click()
  await button("View alternatives").click()
  await page.getByRole("dialog").getByText("Paneer Tikka Bowl", { exact: true }).click()
  await button("Dislike meal").click()
  await expect(page.locator(".pick h3")).not.toContainText(["Paneer Tikka Bowl"])
  await button("Stick with mess").click()
  await expect(page.locator(".hero h2")).toContainText("Breakfast")
  await button("Undo").click()
  await expect(page.locator(".hero h2")).toContainText("Lunch")
})

test("zero budget, deficit, no eligible meals and reset", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await page.goto("/")
  await button("Preferences").click()
  await page.getByLabel("Monthly budget").fill("0")
  await button("Save preferences").click()
  await expect(page.locator(".picks")).toContainText("₹350 over budget")
  await expect(page.locator(".pick")).toHaveCount(0)
  await button("Preferences").click()
  await page.getByLabel("Prior spending").fill("0")
  await button("Save preferences").click()
  await expect(page.locator(".picks")).toContainText("No budget left")
  await button("Preferences").click()
  await page.getByLabel("Monthly budget").fill("10")
  await button("Save preferences").click()
  await expect(page.locator(".picks")).toContainText("No available meals")
  await button("Preferences").click()
  await button("Reset demo").click()
  await button("Reset demo data").click()
  await expect(page.locator(".pick")).toHaveCount(3)
})

test("a failed upload preserves edits and reviewed entries generate predictions", async ({
  page,
}) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Preferences", exact: true }).click()
  await page.getByLabel("Diet").selectOption("Vegetarian")
  await page.getByRole("button", { name: "Save preferences" }).click()
  await page.getByRole("button", { name: "Mess menu" }).click()
  const lunch = page.getByLabel("Friday Lunch")
  await lunch.fill("Fish, Rice")
  await page
    .getByLabel("Upload timetable")
    .setInputFiles({ name: "menu.png", mimeType: "image/png", buffer: Buffer.from("invalid") })
  await expect(page.getByRole("alert")).toContainText("GEMINI_API_KEY")
  await expect(lunch).toHaveValue("Fish, Rice")
  await page.getByRole("button", { name: "Save & plan" }).first().click()
  await expect(page.locator(".hero")).toContainText("vegetarian diet")
  await page.getByRole("button", { name: "Meal plan", exact: true }).click()
  await expect(page.locator(".summary")).toContainText("Uncovered")
})

test("live discovery failure keeps simulated data out of the connected view", async ({ page }) => {
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: { mode: "LIVE", address: { id: "a", addressLine: "Campus" }, vision: true },
    }),
  )
  await page.route("**/api/meals", (route) =>
    route.fulfill({ status: 502, json: { error: "Swiggy unavailable" } }),
  )
  await page.goto("/")
  await expect(page.getByRole("button", { name: "Live Swiggy MCP" })).toBeVisible()
  await expect(page.getByRole("alert")).toHaveText("Swiggy unavailable")
  await expect(page.locator(".pick")).toHaveCount(0)
})

test("unclear extracted cells need review and photos are never persisted", async ({ page }) => {
  await page.route("**/api/status", (route) =>
    route.fulfill({ json: { mode: "SIMULATED", vision: true } }),
  )
  await page.route("**/api/menu/extract", (route) =>
    route.fulfill({
      json: { menu: [{ day: "Friday", meal: "Lunch", dishes: ["Lauki"], needs_review: true }] },
    }),
  )
  await page.goto("/")
  await expect(page.getByText("Simulated", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Mess menu" }).click()
  const photo = await page.screenshot()
  await page
    .getByLabel("Upload timetable")
    .setInputFiles({ name: "menu.png", mimeType: "image/png", buffer: photo })
  await expect(page.getByLabel("Friday Lunch")).toHaveValue("Lauki")
  const save = page.getByRole("button", { name: "Save & plan" }).first()
  await expect(save).toBeDisabled()
  await page.getByLabel("Friday Lunch").fill("Lauki Kofta, Rice")
  await save.click()
  await expect(page.locator(".hero")).toContainText("Lauki Kofta, Rice")
  const state = await page.evaluate(() => JSON.stringify(localStorage))
  expect(state).not.toContain("blob:")
  expect(state.length).toBeLessThan(2000)
})

test("the live UI requests fresh explicit consent and records the confirmed total", async ({
  page,
}) => {
  let orders = 0
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: { mode: "LIVE", address: { id: "a", addressLine: "Hostel entrance" }, vision: false },
    }),
  )
  await page.route("**/api/meals", (route) =>
    route.fulfill({
      json: {
        mode: "LIVE",
        items: [{ id: "meal", name: "Dal Rice", price: 10000, restaurant: "Cafe", veg: true }],
      },
    }),
  )
  await page.route("**/api/swiggy/cart", (route) => {
    const { request } = route.request().postDataJSON()
    if (request.action === "order") {
      expect(request.confirmed).toBe(true)
      expect(request.total).toBe(11800)
      orders++
      return route.fulfill({ json: { orderId: "confirmed", total: 11800 } })
    }
    return route.fulfill({
      json: {
        cart: {
          restaurant: "Cafe",
          items: [{ id: "meal", name: "Dal Rice", quantity: 1, details: [] }],
          subtotal: 10000,
          delivery: 1000,
          taxes: 800,
          discount: 0,
          total: 11800,
          quote: "cart",
        },
      },
    })
  })
  await page.goto("/")
  await page.getByRole("button", { name: "View Dal Rice" }).click()
  await expect(page.getByRole("button", { name: "Simulate purchase" })).toHaveCount(0)
  await page.getByRole("button", { name: "Add to Swiggy cart" }).click()
  const order = page.getByRole("button", { name: /Place real order/ })
  await expect(order).toBeDisabled()
  await expect(page.getByText(/Hostel entrance/).last()).toBeVisible()
  await page.getByRole("checkbox", { name: /I confirm/ }).check()
  await page.getByRole("button", { name: "Refresh cart" }).click()
  await expect(order).toBeDisabled()
  expect(orders).toBe(0)
  await page.getByRole("checkbox", { name: /I confirm/ }).check()
  await order.click()
  await expect(page.locator(".ring strong")).toHaveText("₹2,032")
  expect(orders).toBe(1)
  await page.getByRole("button", { name: "Spending", exact: true }).click()
  await expect(page.getByRole("button", { name: "Undo last change" })).toBeDisabled()
})
