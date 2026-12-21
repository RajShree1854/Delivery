# MessSync

**Which mess meals would you skip this month, and what can you afford to order instead?**

A campus meal planner built for [Swiggy Food for Thought 2.0](https://www.foodforthoughtchallenge.in/). MessSync turns a hostel's weekly menu, a student's preferences and a monthly food budget into a plan for the days they would rather order in.

[Try the demo](#run-locally) · [Explore the features](#what-students-can-do) · [Swiggy integration](#where-swiggy-fits) · [Campus pilot](#how-wed-test-it-on-campus)

## Friday lunch is lauki kofta. What about the rest of the month?

Aarav has ₹2,500 for food outside the mess. He's already spent ₹350. He dislikes today's lunch, but he also knows he'll want to skip breakfast tomorrow. How much of the remaining ₹2,150 can he spend today?

MessSync looks ahead. In this example, it sets aside **₹2,094** for likely skips through month-end, leaving **₹56** unallocated. Today's ₹115 lunch is already in that plan. If Aarav eats at the mess or spends more than expected, the next set of recommendations changes.

![MessSync dashboard showing Aarav's Friday lunch, three alternatives, upcoming skips and the breakdown of his ₹2,150 balance](docs/messsync-dashboard.png)

*Simulated example. Planned amounts are estimates including a fee buffer. They do not reserve money or schedule orders.*

## What students can do

| Student decision | How MessSync helps |
| --- | --- |
| How do I get my timetable in? | Enter up to 28 weekly meal slots, sync a hostel menu or upload a JPG or PNG for Gemini to read. Review uncertain entries before saving. |
| Which meals might I skip? | See upcoming conflicts with dietary preferences and disliked dishes, the reason for each flag and an in-app reminder preview. Choosing **Stick with mess** can lower the priority of similar future conflicts. |
| Can I afford an alternative? | Set a monthly limit, prior spending, preferred meal price and fee buffer. **Meal plan** shows which meals fit and which remain uncovered. |
| What should I order? | Switch between **Balanced**, **Exam Week** for faster options and **High-Protein** for protein-rich dish names. Rate meals, block restaurants and prioritise discounted favourites. |
| What if I ordered elsewhere? | Review recent Swiggy orders, choose which ones count and see how the remaining plan changes. **Spending** shows recorded purchases and supports undo for simulated purchases. |
| Can my hostel reuse the menu? | Share a reviewed timetable with a college and hostel. The first upload for that hostel each month earns a simulated ₹50 reward. No wallet credit is issued. |

### How the planner makes trade-offs

[The planner](shared/planner.ts) repeats the weekly timetable through the end of the current month in Indian Standard Time. It excludes past, unreviewed and already recorded meals. It handles higher-priority conflicts first and spreads allocations across weeks so early meals don't consume the whole budget.

Recommendations use the available balance, meal price, fee buffer, ratings, delivery time and preferences. The planner calculates in paise and recomputes after each decision. **Gemini reads the timetable. The ranking and budget calculations use explicit rules** that can be tested with the same inputs.

## Where Swiggy fits

The mess timetable tells us *when* a student may need an alternative. Swiggy can supply *what's available nearby*, the actual checkout price and recent spending. Together, these could help students plan repeat purchases while staying within a limit they chose.

The [Swiggy Food MCP integration](server/mcp.ts) uses the Model Context Protocol to connect the planner to Swiggy through the server.

| Stage | Implemented capabilities |
| --- | --- |
| Connect | [OAuth with PKCE](server/auth.ts), token refresh and saved address selection via `get_addresses` |
| Discover | [Restaurant and menu search](server/swiggy.ts) via `search_restaurants`, `get_restaurant_menu` and `search_menu` |
| Review | [Cart and coupons](server/checkout.ts) via `get_food_cart`, `update_food_cart`, `flush_food_cart`, `fetch_food_coupons` and `apply_food_coupon` |
| Confirm | `place_food_order` for an explicitly confirmed, immediate cash-on-delivery order with a ₹1,000 cart limit |
| Replan | [Order history](server/orders.ts) via `get_food_orders` and `get_food_order_details` |

> **Use Simulated mode for the walkthrough.** Live checkout can place a real order. A mocked timeout reproduced a second order attempt after one confirmation. Live checkout needs a retry fix and end-to-end verification before use. An expired session can also return sample orders during sync.

## Run locally

Use **Node.js 24 or newer** and npm. From the directory containing `package.json`, run the following commands.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The sample menu, meal recommendations, simulated checkout and sample order history work without a Swiggy account or API key.

### Two-minute walkthrough

1. Open **Overview** and confirm the **Simulated** badge. Find the next likely skip and the reason behind it.
2. Open **Meal plan** to see the rest of the month. Return to **Overview** and switch from **Balanced** to **Exam Week** to compare recommendations.
3. Open a suggested meal, enter **₹127.53** as the final simulated total, keep budget tracking enabled, confirm and select **Simulate purchase**. With the default profile, the balance drops from ₹2,150 to **₹2,022.47**.
4. Open **Spending** and choose **Undo last change**. The balance returns to ₹2,150.
5. Return to **Overview**, select **Sync Swiggy orders** and choose **Count it** on the ₹400 sample order. Inspect the revised balance of **₹1,750** and the updated meal plan.

Picks depend on the date and time. If there are no upcoming conflicts, use **Mess menu** to add a disliked dish to a remaining meal this month and select **Save & plan**. To start over, choose **Preferences → Reset demo**.

### Optional configuration

Copy [`.env.example`](.env.example) to `.env` for local overrides. Keep secrets on the server.

| Variable | Purpose |
| --- | --- |
| `PORT` | Local port, default `3000` |
| `APP_ORIGIN` | Exact app origin for request checks and the Swiggy callback at `/api/swiggy/callback`. Defaults to the local origin during development. |
| `GEMINI_API_KEY` | Enables [photo extraction](server/vision.ts). The server resizes the image, removes metadata and sends it to Gemini with storage disabled. |
| `GEMINI_MODEL` | Set a model available to your key that supports image input and structured output. The example and server fallback currently differ. |

### Development and tests

| Command | Purpose |
| --- | --- |
| `npm test` | Exercise planning, money calculations, mocked Swiggy flows and menu extraction |
| `npm run typecheck` | Check TypeScript across the project |
| `npm run build` | Compile the Fastify server and build the React app with Vite |
| `npm start` | Serve the production build locally |
| `npm run test:browser` | Build and run Playwright flows in Chrome, including mobile widths |

The [React client](client/) stores the personal plan in browser local storage. The [Fastify server](server/) keeps sessions, carts, shared menus and reward claims in memory. A restart clears that server state. The [shared schemas](shared/model.ts) validate data across both layers.

## How we'd test it on campus

**Hypothesis.** Students can anticipate enough mess skips from the weekly menu to make advance budgeting useful. The key question is whether the plan still helps after an unexpected purchase.

1. **Validate the need.** Ask residents of two hostels to mark likely skips on the next week's menu. Compare those predictions with a seven-day meal diary and interview students about mismatches. Use the findings to adjust which conflicts trigger a suggestion.
2. **Test the experience.** Run a four-week opt-in pilot. Compare students using the planner with a group using ordinary food discovery. Track how often students stay within their chosen budget, how often flagged meals match actual skips and how many students return in week four.
3. **Measure Swiggy's opportunity.** Compare completed orders per eligible student across groups, including orders outside MessSync. This helps distinguish additional orders from existing purchases moving into the planner. Estimate contribution after delivery costs, discounts and rewards.
4. **Decide whether to expand.** Expand only if students maintain budget control and incremental contribution is positive. Before a live pilot, add durable storage, verify hostel contributions, isolate simulated data and prevent repeat order submissions. Budget separately for image processing, incentives and campus support.

These are proposed experiments and success measures. The demo data does not represent campus research or measured business impact.

---

[Competition brief and submission terms](https://www.foodforthoughtchallenge.in/) · Public sharing of submitted materials requires prior approval from Swiggy.
