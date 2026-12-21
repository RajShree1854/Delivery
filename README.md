# MessSync

**A meal planner for hostel students who already pay for the mess and have a limited budget for ordering in.**

Every Friday, Aarav sees lauki kofta on the lunch menu. He usually orders something else. This week, he also wants to save enough for Saturday breakfast and dinner.

Swiggy can show him what ₹150 buys nearby. MessSync helps him answer the question that comes first. **If I order today, which meals can I still afford to skip this month?**

![MessSync shows why Aarav might skip Friday lunch, three nearby alternatives and how his ₹2,150 balance is allocated](docs/messsync-dashboard.png)

*Illustrative student profile and simulated food listings.*

## How MessSync plans around the mess

### One hostel menu, a different plan for every student

Students can use a timetable shared by their hostel, enter it manually or upload a photo for Gemini to read. They review unclear entries before planning. One student can share the weekly menu with the whole hostel, while everyone keeps their own preferences.

Aarav sets his location, dietary preferences, disliked dishes, favourite restaurant–dish pairs and restaurants to avoid. His roommate can use the same menu and get a completely different plan.

### A monthly budget that looks ahead

Aarav sets a **₹2,500 monthly budget**, a preferred meal price of ₹150 and a ₹20 buffer for fees. He has already spent ₹350. Here's how the dashboard above accounts for the rest.

| Where the money goes | Amount |
| --- | ---: |
| Remaining after prior spending | ₹2,150 |
| Estimated cost of planned alternatives, including Friday lunch | ₹2,094 |
| Left unallocated | **₹56** |

The planner gives priority to meals Aarav is most likely to skip and spreads the budget across the remaining weeks. If it can't cover every meal, he can see which ones are uncovered. An estimate never reserves money or places an order.

### What counts as a skip?

A **likely skip** is a mess meal the student may choose to miss. MessSync flags it in advance when the menu conflicts with a dietary preference or includes a disliked dish. Each flag explains why it appeared.

Open **Friday lunch** and the recommendations are right there, alongside the mess menu. In Aarav's example, he can compare an Idli Sambar Meal at ₹115, a Boiled Egg Rice Bowl at ₹119 and a Rava Dosa at ₹125. Each estimate includes his ₹20 fee buffer.

MessSync filters out unsuitable and unaffordable options, then ranks the rest by price, delivery time, ratings and personal feedback. A discounted favourite can move to the top. Students can switch between **Balanced**, **Exam Week** for faster delivery and **High-Protein** for dishes with ingredients such as paneer, dal or eggs.

### Two choices, one updated plan

| Aarav's choice | What changes |
| --- | --- |
| **Order an alternative** | He reviews the cart and confirms the final total. If he counts a ₹127.53 order against his budget, his balance becomes **₹2,022.47**. MessSync recalculates the remaining plan. |
| **Stick with mess** | Friday lunch leaves the list. His balance stays at **₹2,150** and the ₹115 estimate becomes available for other meals. |

Students can also sync recent Swiggy orders and decide which ones count. A dinner ordered outside MessSync can change what the planner recommends next week.

### When a dislike stops predicting a skip

Aarav dislikes lauki kofta, but he might still eat Friday lunch because he likes the dal served with it. His choices tell us something his profile alone can't.

**Today**, choosing **Stick with mess** lowers the priority of future dislike-based flags for the same combination of dishes that month. Dietary conflicts keep their priority.

**The next step** is to recognise a weekly habit. If Aarav eats the same Friday lunch for three or four consecutive weeks, MessSync would stop flagging that particular lunch. His dislike would still apply to other meals, and a change to Friday's menu would give the planner a reason to reassess.

## Why this makes business sense for Swiggy

The hostel timetable gives Swiggy an early signal of a recurring ordering occasion. A student who opens the app at 1 pm has already decided to look for lunch. A student reviewing Sunday's timetable is still deciding **which lunches are worth spending on**.

Swiggy can connect that decision to nearby restaurants, current prices, coupons, checkout and recent order history through its Food MCP integration. Three business opportunities follow.

| Opportunity | How it could work | What to measure |
| --- | --- | --- |
| Reach a hostel through one shared menu | One upload saves other residents the effort of entering 28 meal slots. A proposed ₹50 first-uploader reward is simulated in the prototype. | Students who create a plan per shared menu and incentive cost per activated student |
| Earn repeat use within a student's budget | Students return to check the next likely skip, compare affordable options or adjust after an unexpected order. | Four-week retention, completed orders per student and the share staying within budget |
| Improve restaurant discovery | Show nearby restaurants when a specific meal fits the student's preferences and remaining allowance. | First orders from newly discovered restaurants and repeat orders from those restaurants |

### Would Swiggy gain orders or just move them?

That's the central question for a campus pilot. Start with a week of meal diaries to compare predicted skips with actual choices. Then run a four-week pilot across two hostels, randomly offering participating students either MessSync or the usual Swiggy discovery experience.

Compare **all completed Swiggy orders per student** across both groups, including orders placed outside the planner. Measure incremental contribution after delivery costs, discounts, menu rewards and image processing. Track budget adherence and how often students dismiss suggested skips alongside order growth.

The case for expanding is strongest if Swiggy earns additional contribution while students stay within budget. Sometimes the most useful recommendation is to eat at the mess today and keep enough for a meal they genuinely want tomorrow.
