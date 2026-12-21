# MessSync

You've paid for the mess. You've also seen Friday's lunch.

MessSync checks your hostel menu for meals you're likely to skip and finds Swiggy alternatives you can afford through the end of the month.

[Run locally](#run-locally) · [System design](#system-design) · [MCP setup](#mcp-configuration) · [API](#api-endpoints)

<p align="center">
  <img src="docs/messsync-dashboard.png" width="680" alt="Demo dashboard showing Friday lunch, three alternatives and the monthly budget">
</p>

### Workflow

Friday means lauki kofta. Aarav has ₹2,150 left, but he's already planned to spend ₹2,094. Can he afford a ₹115 lunch?

Yes. It's in the ₹2,094. Counting it twice would be a bug.

<p align="center">
  <img src="docs/workflow.svg" width="560" alt="Friday lunch is a likely skip. Eating at the mess frees up ₹115. A ₹127.53 order leaves ₹2,022.47 for the month.">
</p>

- **Profile.** Set your diet, dislikes, favourites and blocked restaurants. Pick a monthly budget, a price per meal and a little extra for fees.
- **Menu.** Use your hostel's shared copy, type it in or upload a photo. Gemini reads the photo. You check anything it flags.
- **Skips.** A skip is a mess meal you'll probably pass on. Open one to see why it came up and compare alternatives. Use Balanced, Exam Week or High-Protein to rank meals by price, speed or ingredients.
- **Stick with mess.** Eat there anyway and MessSync gives that combination of dishes less weight for the rest of the month. Dietary warnings stay on.
- **Spending.** The final bill replaces the estimate. Ordered directly on Swiggy? Sync your orders and choose which ones count.

### Business impact

One upload can serve an entire hostel. The prototype simulates a ₹50 reward for the first menu each hostel shares every month. The question for Swiggy is how many students build a plan from that upload and come back next week.

If Aarav would have ordered anyway, we get zero credit for that order.

We'd start with a week of meal diaries to see how often we predict skips correctly. Then we'd randomly split volunteers from two hostels between MessSync and regular Swiggy for four weeks.

| What we'd check | What we'd count |
| --- | --- |
| Reach | New plans per menu and reward cost per new user |
| Student value | Four-week retention and the share who stay within budget |
| Swiggy's return | Difference in total orders per student across groups and contribution after delivery, discounts, rewards and image processing |

### System design

Gemini reads the menu. [TypeScript does the maths](shared/planner.ts). The planner runs in the browser, prioritises dietary conflicts and dislikes, spreads spending across weeks and shows which meals the budget won't cover.

Profiles, menus and spending history live in local storage. [Fastify](server/app.ts) keeps sessions, carts, shared menus and reward claims in memory. Restart the server and those are gone.

<details>
<summary>UML sequence diagram</summary>

```mermaid
sequenceDiagram
    actor Student
    participant UI as React client
    participant API as Fastify API
    participant AI as Gemini
    participant MCP as Swiggy Food MCP
    opt Student uploads a menu photo
        Student->>UI: Select timetable
        UI->>API: POST /api/menu/extract
        API->>AI: Send processed image
        AI-->>API: Structured meal rows
        API-->>UI: Validated menu for review
    end
    Student->>UI: Save menu and preferences
    UI->>API: POST /api/meals
    alt Connected with selected address
        API->>MCP: Search restaurants and fetch menus
        MCP-->>API: Available dishes and prices
    else Simulated mode
        API->>API: Filter sample catalogue
    end
    API-->>UI: Eligible meals and mode
    UI->>UI: Allocate budget and rank alternatives
    UI-->>Student: Show likely skips and meal costs
```

</details>

### Run locally

Node.js 24+ and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The simulated menu, checkout and order history work without credentials. Try **Stick with mess**, then **Undo**.

For photo uploads, copy [`.env.example`](.env.example) to `.env`. Set `GEMINI_API_KEY` and choose a `GEMINI_MODEL` that supports images and structured output.

`npm test` runs the unit and integration tests. `npm run build` type-checks and builds. `npm run test:browser` runs Playwright in Chrome.

### MCP configuration

**Connect Swiggy** registers an OAuth client through the [server's MCP client](server/mcp.ts). Sign in and choose a saved address. Tokens stay on the server.

| Setting | Value |
| --- | --- |
| Transport | Streamable HTTP at `https://mcp.swiggy.com/food` |
| Authentication | [OAuth authorization code with PKCE](server/auth.ts), scope `mcp:tools` |
| Local origin | `APP_ORIGIN=http://localhost:3000` and `PORT=3000` by default |
| Callback | `{APP_ORIGIN}/api/swiggy/callback` |

In deployment, set `APP_ORIGIN` to the exact HTTPS origin without a trailing slash.

<details>
<summary>Swiggy tools used by MessSync</summary>

| Capability | Tools |
| --- | --- |
| Discovery | `get_addresses`, `search_restaurants`, `get_restaurant_menu`, `search_menu` |
| Cart | `get_food_cart`, `update_food_cart`, `flush_food_cart` |
| Offers | `fetch_food_coupons`, `apply_food_coupon` |
| Checkout | `place_food_order` |
| Order history | `get_food_orders`, `get_food_order_details` |

</details>

> **Keep demos in simulated mode.** Live checkout places real cash-on-delivery orders. A mocked timeout caused a second submission attempt. An expired session can also return sample orders during sync.

### API endpoints

POSTs need an allowed `Origin`. Send JSON except for photos. Money is in integer paise. [Schemas](shared/model.ts) · [Handlers](server/app.ts)

<details>
<summary>All 13 routes</summary>

| Method | Path | Input and result |
| --- | --- | --- |
| GET | `/api/status` | Returns mode, selected address and photo extraction availability |
| POST | `/api/swiggy/connect` | Starts OAuth and returns the authorization URL |
| GET | `/api/swiggy/callback` | Exchanges `code` after checking `state`, then redirects to the app |
| POST | `/api/swiggy/disconnect` | Clears the session and returns updated status |
| POST | `/api/swiggy/addresses` | Takes `page` and returns saved addresses |
| POST | `/api/swiggy/address` | Selects a previously fetched address by `id` |
| POST | `/api/meals` | Takes `mode`, `location`, `preferences` and `budget`. Returns eligible meals |
| POST | `/api/orders/outside` | Returns recent orders and the source mode |
| POST | `/api/swiggy/cart` | Takes `addressId` and `request`. Supports `get`, `add`, `clear`, `coupons`, `apply` and `order` |
| POST | `/api/menu/extract` | Accepts raw JPEG or PNG up to 8 MiB and returns timetable rows |
| GET | `/api/campus` | Lists colleges, hostels and menu availability |
| GET | `/api/campus/menu` | Looks up a shared menu by `college` and `hostel` query parameters |
| POST | `/api/campus/menu` | Accepts `college`, `hostel`, `menu` and `uploadedBy`. Returns the menu and any simulated reward |

</details>

### Future scope

- **Swiggy checkout.** Add a checkbox that says “Count this order towards my monthly budget”. Tick it and MessSync will deduct the final bill, recalculate what you can spend on each remaining meal and update your recommendations for the rest of the month.
- **One hostel, one delivery.** If 15 students order from two or three kitchens on the same street, one rider could pick up all 15 meals and meet everyone at the hostel gate. Nobody has to agree on dinner.
- **One restaurant on quieter campuses.** Where restaurants are spread out, pick a local favourite for the night and negotiate a group discount. Everyone still gets to choose their own dish.
- **Show how close you are to free delivery.** Give each restaurant a live count for your hostel. “8 of 10 orders in. Two more and delivery is free.”
- **Keep solo orders open.** Show both totals, including delivery fees, side by side. If you'd rather order on your own, go ahead.

### Contributors

[Raj](https://github.com/RajShree1854) · [Ansh Gupta](https://github.com/Ansh-Gupta06) · [Shashwat Kumar](https://github.com/shashwatkumar-alt)
