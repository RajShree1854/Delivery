# MessSync

A meal planner for hostel students who already pay for the mess. MessSync reads the weekly menu, identifies meals a student is likely to skip and suggests Swiggy alternatives within a monthly budget.

[Workflow](#workflow) · [Business impact](#business-impact) · [System design](#system-design) · [Run locally](#run-locally) · [MCP configuration](#mcp-configuration) · [API endpoints](#api-endpoints) · [Future scope](#future-scope) · [Contributors](#contributors)

![MessSync demo showing Friday lunch, three alternatives and the monthly budget](docs/messsync-dashboard.png)

## Workflow

Aarav has ₹2,150 left for the month. Friday's lunch includes lauki kofta, a dish he dislikes. Can he order lunch and still afford the meals he'd rather skip next week?

![MessSync checks the weekly menu against diet and dislikes, ranks alternatives by budget and preferences, then updates the plan. Eating at the mess leaves ₹2,150. Confirming a ₹127.53 order leaves ₹2,022.47.](docs/workflow.svg)

1. **Set up a profile.** Choose a diet, list disliked dishes, save favourites and block restaurants. Set a monthly limit, preferred meal price and allowance for fees.
2. **Add the timetable.** Use a shared hostel menu, enter meals manually or upload a photo. Gemini extracts the timetable and flags unclear entries for review.
3. **Review likely skips.** A skip is a mess meal the student expects to miss. Each prediction explains the conflict and shows alternatives for that meal. Balanced, Exam Week and High-Protein adjust the ranking for price, speed and ingredients.
4. **Choose what to eat.** Aarav's plan allocates ₹2,094 of his ₹2,150 balance, including ₹115 for Friday lunch. Choosing **Stick with mess** frees that ₹115 for other meals. If his final bill is ₹127.53, he has ₹2,022.47 left for the month.
5. **Keep the plan current.** Students can count or ignore recent Swiggy orders made outside MessSync. Choosing the mess lowers the priority of future dislike-based flags for the same combination of dishes that month. Dietary conflicts keep their priority.

## Business impact

A hostel timetable gives Swiggy an early indication of when students may want to order. One resident can share a menu for the whole hostel, while each student sees a plan based on their own budget. The business question is whether this brings in additional orders at a cost Swiggy can sustain.

| Question | Measure |
| --- | --- |
| Does menu sharing reduce the cost of reaching students? | First plans created per shared menu and reward cost per new planner |
| Do students keep using it? | Four-week retention and the share of students staying within budget |
| Does Swiggy gain profitable orders? | Additional completed orders per student and contribution after delivery costs, discounts, rewards and image processing |

**Proposed pilot.** Start with a week of meal diaries to compare predicted skips with actual choices. Then randomly assign participating students across two hostels to MessSync or the regular Swiggy experience for four weeks. Compare all Swiggy orders per student across groups so an existing purchase moving into the planner doesn't count as growth. The prototype simulates a ₹50 reward for the first menu shared per hostel each month.

## System design

The React client runs the [planner](shared/planner.ts) locally. It spreads the available budget across the remaining weeks, prioritises dietary conflicts and dislikes, and shows meals it cannot cover. Gemini handles photo transcription. The ranking and budget calculations use deterministic rules.

### UML sequence diagram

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

The browser stores the profile, timetable and spending history in local storage. The [Fastify server](server/app.ts) keeps OAuth sessions, carts, campus menus and reward claims in memory. A restart clears that server state.

## Run locally

Use Node.js 24 or newer and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). **Simulated mode** includes a sample timetable, meals, purchase confirmation and order history. It requires no credentials. Try **Stick with mess**, then **Undo** to see how one decision changes the plan.

For optional photo extraction, copy [`.env.example`](.env.example) to `.env`, set `GEMINI_API_KEY` and choose a `GEMINI_MODEL` available to your account that accepts images and returns structured output.

Run `npm test` for unit and integration tests, `npm run build` for type checking and production builds, and `npm run test:browser` for Playwright tests in Chrome.

## MCP configuration

MessSync runs its own [Model Context Protocol client](server/mcp.ts) on the server. It registers an OAuth client dynamically when the student selects **Connect Swiggy**.

| Setting | Value |
| --- | --- |
| Transport | Streamable HTTP at `https://mcp.swiggy.com/food` |
| Authentication | [OAuth authorization code with PKCE](server/auth.ts), scope `mcp:tools` |
| Local origin | `APP_ORIGIN=http://localhost:3000` and `PORT=3000` by default |
| Callback | `{APP_ORIGIN}/api/swiggy/callback` |

For a deployed instance, set `APP_ORIGIN` to the exact HTTPS origin without a trailing slash. After authorization, select a saved address to enable nearby discovery. Access and refresh tokens stay on the server.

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

> **Use simulated checkout for demos.** Live checkout can place a real cash-on-delivery order. A mocked timeout triggered a second submission attempt. An expired session can also return sample orders during sync.

## API endpoints

All routes use the `/api` prefix shown below. POST requests require an allowed `Origin` header. Send JSON except for photo uploads. Monetary values are integer paise. See the [request schemas](shared/model.ts) and [route handlers](server/app.ts).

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

## Future scope

- **Weekly habits.** After three or four consecutive Fridays eating the same mess lunch, stop flagging that lunch until the menu changes. Keep dietary warnings active.
- **Reliable checkout.** Prevent duplicate submissions after timeouts, reconcile uncertain orders and keep sample data out of expired live sessions.
- **Campus rollout.** Persist shared menus and reward claims across restarts. Verify hostel contributions before issuing real rewards.

## Contributors

[Raj](https://github.com/RajShree1854) · [Ansh Gupta](https://github.com/Ansh-Gupta06) · [Shashwat Kumar](https://github.com/shashwatkumar-alt)
