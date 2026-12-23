# Vault — Personal Wealth OS

> A static personal finance + retirement planning dashboard. Sign in with Google and your data is saved in your own account in Vault's Firebase database (only you and Vault's owner can read it). Nothing is kept in the browser. No server of your own to run.

**🌐 Live demo:** [toysrlife.github.io/vault](https://toysrlife.github.io/vault/) · **📂 Repo:** [github.com/ToysRLife/vault](https://github.com/ToysRLife/vault)

---

All data lives in Firestore under your Google account, one table per kind of data; CSV import/export keeps copies on disk. Visitors who don't sign in can try sample data, which is never saved. The seed data shipped here is **sample/example**.

## Highlights

- **Simple mode** — one screen and one box: type or say what happened in plain English ("spent 500 on vegetables", "home loan left is 18 lakh") and Vault shows a check card before saving. Rule-based and fully in your browser; switch back to the detailed app anytime

- **Net Worth Dashboard** with investor-grade KPIs: Liquid Net Worth, Debt-to-Asset Ratio, Months of Runway, Savings Rate, FI (Financial Independence) Coverage
- **Path to Financial Independence** panel, worked out year by year from the Future tab: the money you'd need to stop working now, the earliest year you could stop, your age then, and how long your plan's money lasts, with a "How this is worked out" breakdown
- **Liquidity Ladder**: classify investments into Emergency / Short / Medium / Long buckets with rebalancing insights
- **Gold by weight**: write the grams in a gold holding's notes ("50 g 22K", "12 units" for SGB) and Vault shows total grams and values them at today's gold rate (international price + India import duty, or your jeweller's rate)
- **Savings accounts**: add bank balances as Investments holdings with Category = Savings (or the **+ Savings Account** button); they get their own Future row at a savings interest rate and count toward liquid net worth
- **Future Projection** with year-by-year segments (income, investments, expenses) and per-year overrides
- **Real-return toggle**: switch projection between nominal and today's purchasing power
- **Monte Carlo Simulation**: 200 random paths with per-asset-class volatility, success rate, percentile fan chart, automatic diagnostics + fix suggestions
- **Retirement milestones**: Equity → Debt rebalance year, PF/NPS locked until it unlocks (age 60), then split into money you can use and a pension annuity that pays income
- **Goals tracker**: time-bound milestones (retirement, education, home, etc.) with on-track status and required-contribution math
- **Plan vs Actual** with monthly/annual view modes and editable Actual cells (per-period overrides)
- **Expenses** with monthly/yearly/category filters and trend charts
- **Statement upload**: auto-detects ICICI, SBI, Axis credit card PDFs and extracts transactions
- **Master categories**: pickable from dropdowns when adding transactions; full CRUD in Settings
- **Light & Dark theme** with smooth transitions
- **Mobile-friendly**: slide-out drawer nav via hamburger menu

## Quick Start

### Option A — Try it
Open **https://toysrlife.github.io/vault/** and click **Try with sample data** (nothing is saved), or **Sign in with Google** to keep your own data.

### Option B — Run it locally
1. Clone or download this repo and do the one-time Firebase setup below
2. Serve the folder over http (Google sign-in doesn't work from `file://`):
   `python -m http.server 8000` then open **http://localhost:8000**
3. Sign in with Google. Use **Settings → Export All CSVs** any time for a copy on disk

### Option C — Your own copy
1. Fork this repo, create your own Firebase project (below) and put its config in `js/firebase-config.js`
2. Enable GitHub Pages (Settings → Pages → Source: `Deploy from a branch` → `main` / root)
3. Add `<your-username>.github.io` to Firebase → Authentication → Settings → Authorized domains

## Firebase Setup (one time)

1. **Create the project**: [Firebase console](https://console.firebase.google.com) → *Add project* (e.g. "vault"). Google Analytics isn't needed.
2. **Turn on Google sign-in**: *Build → Authentication → Get started → Sign-in method → Google → Enable*, pick a support email, save.
3. **Allow your web addresses**: *Authentication → Settings → Authorized domains*. `localhost` is there already; add `toysrlife.github.io` (or your own GitHub Pages domain).
4. **Create the database**: *Build → Firestore Database → Create database*, choose a location (e.g. `asia-south1` Mumbai; this can't be changed later), start in **production mode**.
5. **Publish the rules**: *Firestore → Rules*, replace everything with the contents of [`firestore.rules`](firestore.rules), click *Publish*. (Or with the Firebase CLI: `firebase deploy --only firestore:rules`.) Each person can then read and write only their own data.
6. **Register the web app**: *Project settings (gear) → General → Your apps → Web (`</>`)*, give it a name (no Hosting needed), then copy the `firebaseConfig` values into [`js/firebase-config.js`](js/firebase-config.js). These values are not secrets and are safe to commit.

Tables are created automatically: on first sign-in Vault creates `users/{your uid}`, and each table (`investments`, `loans`, `transactions`, …) appears under it the first time a row is saved.

**Moving data from the old browser-only version:** sign in from the same browser and web address you used before. Vault finds the old browser copy, offers to move it into your account, and then deletes it from the browser. If your old data was opened from `file://`, export CSVs from the old version first, then sign in and use **Settings → Import All CSVs**.

## Project Layout

```
vault/
├── index.html              Entry point — single page app
├── css/styles.css          Design system, dark + light themes
├── js/
│   ├── seed-data.js        Embedded sample CSVs (file:// fallback)
│   └── app.js              All app logic (single file, no build step)
├── data/                   Master CSV files (sample data)
│   ├── investments.csv
│   ├── loans.csv
│   ├── real_estate.csv
│   ├── transactions.csv
│   ├── planned_budget.csv
│   ├── projection_segments.csv
│   ├── projection_segment_yearly.csv
│   ├── actual_overrides.csv
│   ├── future_projections.csv
│   ├── goals.csv
│   ├── reward_targets.csv
│   ├── taxonomy.csv
│   └── README.md (this file)
└── README.md
```

## How It Works

### Data Model
- CSV-first. Every entity has a schema in `CSV_SCHEMAS` inside `js/app.js`.
- Sample data comes from `data/*.csv` (or the embedded copy in `js/seed-data.js`).
- After Google sign-in, data loads from Firestore (`users/{uid}/{table}/{rowId}`, one document per row, plus `users/{uid}` for settings). Every edit sends only the changed rows, within a second (`js/cloud.js`). Firestore's offline cache is off and the sign-in is held in memory, so nothing is kept in the browser; you sign in each visit.
- `Settings → Export All CSVs` writes your current state to disk as CSV downloads.
- Bumping `SEED_VERSION` only **adds** missing sections; never overwrites your data.

### Projection Engine
- Each investment segment has its own ROI, volatility, contribution schedule, and current balance.
- The **Future tab** holds the full **FI card** (moved from the Dashboard, which now shows only the key FI numbers), the plan settings, the **Net Worth Projection** chart (with your **FI year marked**), Monte Carlo and the year-by-year table. It no longer repeats your income, expenses and investments: those live on the Income, Planned Expenses, Investments and Real Estate tabs and in **Settings → Investment categories**.
- **Investment categories (Settings)**: Equity, FD, Gold, Savings, Retirement, Business, Other, Real Estate and Pension annuity are built in (their tax rules and whether they're locked until 60 are fixed). Add your own (PPF, Crypto, Bonds…) and choose how each is taxed (like equity, like gold/property, like FD, or tax-free) and whether it's locked until PF/NPS unlocks (then all of it becomes money you can use). Each category is one Future row.
- Per category: **Default return**, **SIP step-up** (yearly growth of contributions) and **Contribute until** (blank = until your work income ends, so contributions follow your salary's end year).
- Each Future row: **Current Balance** = total current value and **Annual Contribution** = total *Annual Contrib* of the holdings in that category (or of all Real Estate properties); **Return** = the holdings' own *Return %* averaged by value, with blank ones using the category's default. Until a category has any Annual Contrib entered, its row keeps its previously saved plan value (highlighted amber).
- Yearly contributions saved on the Future tab before holdings had their own *Annual Contrib* are moved onto the holdings once (split by value within a category), so the Investments tab shows what the plan uses.
- Rows typed on the Future tab before show **Move to holdings** on the Investments tab, which makes them a holding (and a category if needed) without changing the plan. When your data first loads, each built-in category takes the return, step-up and end year its Future row already used.
- Net worth = sum of investment balances over time. The **Can use** column and the dashed chart line show the part you could actually spend that year.
- Income and expense rows follow their own start/end years and yearly growth, so rent, EMIs and school fees stop when they end.
- Cash-flow shortfalls (income < expenses + contributions) are drawn proportionally from **money you can use** only: never from PF/NPS before it unlocks, and never from property you keep. If that runs out, the year is marked **short**.
- Income left over before you stop working is treated as spent by default; choose **Add to Savings** on the Future tab or the FI card to save it instead.
- Ages come from **Your birth year** (Future tab or FI card); if it's blank, from the PF/NPS unlock year − 60. Phases follow when your work income ends.
- **▶ on a row** (Income, Planned Expenses, and the **Contributions & returns by year** cards on the Investments and Real Estate tabs) changes amounts over time: **"Change from YEAR on"** sets a new yearly amount from that year, growing by its own % a year, until a later change (add one per change, e.g. a SIP hike in 2027 and another in 2029). Typing a value for a single year still works and wins over these. Return % can be changed per year too.
- Investment rows count from the current year, so a holding's **Annual Contrib** always means this year's amount; it grows by the category's SIP step-up from next year.

### Financial Independence
- **The test:** you're financially independent from the first year you could stop working (income rows marked "stops when I stop working", like Salary and Bonus, and all investment contributions end) and still pay every expense, every year, until the last projected year.
- **FI number today:** the money you can use you'd need right now to stop working today and pass that test. **Coverage** = the money you can use now ÷ that number.
- **Years to FI / FI year:** the earliest year you could stop, found by trying each year in turn.
- **Your plan as entered:** whether the money you can use lasts through the last projected year, or the year it runs short.
- **What counts:** Equity, FD, Gold, Savings and other investments, plus property you tick as something you'd sell (land and plots are ticked by default; homes and flats aren't). PF/NPS counts only from its unlock year. Loans with no EMI row in your expenses are paid off from your money first.
- The quick 25× rule is still shown in the breakdown for comparison.
- **FI Number Then**: the money you can use you'd need at the end of your last working year (when you reach FI) to never run short, in that year's ₹ and in today's money, next to what the plan says you'd have by then.
- **When there's no FI year**, the card says why: when your work income ends, the year your money runs out even if you work until then, and what's behind it (tax, the move from equity to FD). It then lists single changes that would give you an FI year, each tried on your plan: save leftover income, change the spending order, move equity to FD later, plan to a younger age, spend X% less, or work N more years. Settings changes and "keep working" (which moves the end year of your work income and the contributions ending with it) have a **Use this** button; "spend less" says what to change on the Future tab, since you choose which expenses to cut. After a **Use this**, a note under the card names the setting and its old and new value, with **Undo** and **Keep it**.

### Tax (India, FY 2026-27 rules)
Included by default in the Future tab, the FI card and Monte Carlo (untick **Include tax** on the FI card to see numbers before tax):
- **Selling** equity or equity funds pays 12.5% (+4% cess) on the gain part, after the first ₹1.25L of gains each year. Gold, land, business and other assets pay 12.5% on the gain. Vault sells enough to cover the expense *and* the tax. Gains come from each holding's **Invested** amount (property: **Acquired cost**); a holding with none counts as bought at today's value.
- **Moving Equity to FD** in the rebalance year is a sale, so its gains are taxed then.
- **Interest** (FD, savings) is taxed every year, even if you leave it where it is: at **Tax rate on FD & savings interest while you work** (default 30%; about 34% above ₹50L with surcharge) until your work income ends, then with the new-regime slabs (nothing up to ₹12L thanks to the Section 87A rebate, then 5% to 30%, +4% cess) together with pension, rent (70% of it) and other income.
- **PF/NPS**: EPF/VPF holdings come out tax-free; NPS up to 60% of its corpus. A bigger NPS lump sum is taxed at slab rates.
- **Tax limits rise with inflation** (on by default): the slabs, the ₹12L rebate and the ₹1.25L exemption grow with your inflation reference. Untick it to keep them at today's amounts.
- **Spend first**: when income falls short, take money in proportion (default), FD & savings first, equity first, **tax-smart** (equity up to the tax-free ₹1.25L of gains first, then FD and savings, then the rest), or **buckets** (see *Buckets and tax by person* below).
- **Tax each person separately** (FI details, off by default): each holding's owner (Self, spouse, parents, HUF…) pays their own tax. Each person gets their own ₹1.25L of tax-free equity gains a year; interest on FDs in the name of someone with little other income is taxed at their slab (often nothing), and an HUF pays slab rates without the ₹12L rebate. A family member who isn't marked *Separate taxpayer* on Family & cover counts as you; an owner name that isn't on Family & cover (such as *HUF*) is taxed on its own. FI details lists who's taxed separately. Money sold from one person's holdings is assumed to be gifted within the family (no tax on gifts to relatives; clubbing rules for a spouse's or minor's income aren't modelled).
- **Book tax-free gains every year** (FI details, off by default): each year, sell and buy back enough equity to use each person's ₹1.25L of tax-free gains. This raises your cost, so you pay less tax when you sell for real. The Investments tab shows what to book before 31 March this year.
- Income rows are treated as take-home pay. Surcharge and the old regime aren't modelled. Not tax advice.

### Monte Carlo
- 200 simulations with normal-distribution returns per segment.
- Default volatility: Equity 18% · Gold 15% · FD 2% · Real Estate 8% · Retirement 4% · Business 30%.
- Uses the same engine as the Future tab and FI card (including tax); only investment returns are random.
- Reports success rate (% of futures that never run short), 10th/50th/90th percentile outcomes, and auto-generated fix suggestions when the plan is fragile.

### Retirement Milestones
- **Equity → Debt rebalance year**: at the chosen year, all Equity moves to FD (kills sequence-of-returns risk post-retirement).
- **PF/NPS unlock year** (default age 60): until then PF/NPS can't be spent. Then the annuity portion (default 40%) buys a pension that pays the Pension Annuity row's ROI every year as income, and the rest moves to FD. If only part of your bucket is NPS, lower the annuity % to match.
- Both apply in deterministic projection and Monte Carlo.

## Admin Page

Vault's owner can open **/admin/** (for example https://toysrlife.github.io/vault/admin/, or **Settings → Open admin page** when signed in as the owner) to:

- see every account: name, email, when they joined and last saved, the last thing they did, Simple or Detailed mode
- open one account read-only: net worth, investments, property, loans, planned income and expenses, settings, recent activity, and every table they've saved
- **delete an account's data** (their record and every table), after typing their email to confirm. Their Google sign-in stays; remove it in Firebase → Authentication if you want.

Who counts as the owner is set in two places that must match: `VAULT_ADMIN_EMAIL` in `js/firebase-config.js` (shows the page) and `isOwner()` in `firestore.rules` (actually allows reading and deleting other accounts, and only for that Google account with a verified email). Publish `firestore.rules` in Firebase → Firestore → Rules after changing it. The page writes nothing else and keeps nothing in the browser.

## Simple Mode

Click **Switch to Simple mode** (sidebar) or **Simple mode** (phone top bar). You can also open `index.html?simple`. Vault remembers the mode you used last.

Type or tap the mic (voice uses your browser's speech-to-text; English, India) and say things like:

| You say | What Vault does |
|---|---|
| "Spent 500 on vegetables" · "Paid 1200 for petrol by card" | Adds a transaction (Grocery › Vegetables, Fuel › Petrol…); money paid from the bank comes off your Savings balance |
| "Salary 1.25 lakh came" · "Got 5k bonus" | Logs it under **Money Received** (Income tab) and adds it to Savings |
| "Put 10k in SIP" · "Add 10 lakh to NPS" · "Bought gold for 50k" | Adds to that holding and takes it out of Savings |
| "Add 10 lakh to savings account" · "Deposit 20000 in bank" | Adds to your Savings balance (new money, nothing else changes) |
| "My savings is 1.5 lakh" · "Gold is now 6.5 lakh" · "House is worth 40 lakh" | Updates that balance (creates a Savings account if you have none) |
| "Home loan left is 18 lakh" · "Took a car loan of 5 lakh" | Updates or adds the loan |
| "My PF is 12,500 a month" · "Salary is 1 lakh per month" | Updates the Annual Contribution / monthly income used by the Future tab |
| "How much did I spend on food this month?" · "How much do I owe?" · "Can I buy a 50k phone?" | Answers from your data |

After every sentence Vault shows a **check card** with its best guess, and every part is a dropdown you can change: **What is it?** (Money went out · Money came in · Saved or invested · It's now worth… · Loan), the amount, which holding or category, which account it was paid from, and when. If Vault guessed a holding it highlights it in amber so you can check; if something is still missing (say, what a payment was for), the card says so and **Yes, save it** waits until you pick it. Every save has **Undo**.

**Naming new things.** Pick anything under **Add new** (a bank savings account, an investment, a property, a loan) and a **Name** box appears, so a second NPS can be "NPS Maa" and a new account "Savings Papa". Vault suggests a name it isn't already using, picks one up from what you said ("add 2 lakh to savings dadi" → *Savings Dadi*), and stops you from reusing a name you already have. Spending on something that isn't in the list goes under **Something else** with your own name for it ("spent 300 on a haircut" → *Haircut*), and the same works for money coming in ("got 15,000 from freelance work"). When money comes from, or goes, **Somewhere else** than your accounts, an optional box lets you say where (*FD maturity*, *Paytm wallet*). The rules are plain JavaScript in `js/simple.js` — no AI, no server. In Chrome and Edge, the browser's speech-to-text may send audio to the browser maker's speech service; typing never leaves your device.

## Gold by Weight

For each gold holding (Category = Gold, or a name with Gold/SGB), put the weight in the notes:

- `50 g`, `50 gms`, `25g + 30g` (added up), `2 tola`, `1 kg`; for SGBs `12 units` (1 unit = 1 gram)
- purity: `22K`, `18 kt` or a hallmark (`916`, `750`, `999`); if missing, ornaments count as 22K and SGB / coins / bars as 24K

Vault then sets the holding's value to **grams × today's rate**. The Dashboard shows a Gold card with total grams, worth today and the rate; Simple mode shows grams in "See all" and answers "How much gold do I have?".

**Today's rate** is the international gold price in rupees from a free daily feed ([fawazahmed0/currency-api](https://github.com/fawazahmed0/exchange-api) on jsDelivr), plus India's import duty (default 15%, the rate since 13 May 2026; change it on the Gold card). It's checked when you open Vault, at most every 6 hours. Prefer your jeweller's price? Type it on the Gold card or say "gold rate is 12,500 per gram" in Simple mode; it's used until you switch back. The price download sends nothing about you. Offline, the last rate is kept.

## Maturing and set-aside holdings
Each holding (Investments → ✎) can say when it matures and what it's for. Your FI plan uses all of it:
- **Matures (year)**, and **Can you use it before it matures?**: *Any time*, *No, locked until it matures*, or *SSY: half from age 18 for education, the rest at maturity*.
- **New money until (year)**: for example SSY, which takes deposits for 15 years from opening. The plan stops that holding's contributions after this year.
- **Tax-free at maturity?**: SSY, PPF, and an SGB bought in the RBI issue and held throughout. Locked tax-free money grows without tax, and at maturity there's no tax on the gain.
- **Set aside for (family goals)**: up to three goals in order, such as SSY for a child's college, *then* her wedding with what's left; an FD for a wedding; a fund for the car. Set-aside money pays its goal first, in the goal's years (within the lock rules), and isn't spent on anything else. If it matures before the goal, it's kept for the goal and earns like an FD. What's left after the first goal goes to the next one (kept, and earning like an FD if it has matured), and only after the last goal does the rest become money you can use. Deleting a goal takes it off the holdings that pay it.
- When it matures with no goal waiting, it becomes money you can use (FD), the same way PF/NPS unlock works.

Names suggest settings: SSY, PPF, SGB, NSC/KVP and FD get a suggested lock and tax setting you can change. A holding with only a maturity date and no other setting is treated as before. In your plan, locked and set-aside money isn't counted as money you can spend. The goals it pays need less from the rest, so the FI number reflects money already set aside.

The Investments rows show "matures 2037 · half at 18 · tax-free · new money until 2031 · for Riya's college" (search finds holdings by goal too). The Goals tab shows what's set aside for each goal and how much of it that pays, and the After FI card lists maturities and goals paid from set-aside money.

General information; check your SGB's tax treatment with your CA.

## Family goals (Goals tab)
Big family costs your plan pays for, saved in your account as the table `family_goals`. Add one with a quick button: **Kids' college**, **Wedding / gift**, **Car**, **Renovation**, **Parents' health** or **Other**.
- Each goal is a cost in today's money that rises at its own rate (defaults: college 8%, medical 8%, wedding 6%, renovation 6%, car 5%). It happens once, every year for a while (college), or every N years (a car every 10 years until your age 75, less what the old car sells for; parents' health every 3 years until their age 90).
- College and weddings follow the child's age (from Family & cover, or a birth year): for example from 18 for 4 years, or a master's at 22 for 2.
- Goals marked **Count it in my plan** become read-only rows in your own Planned Expenses category (picked on the goal; defaults: college → Kids & Education, car → Transport & Vehicle, renovation → Housing, parents' health → Health). Each row is named and shows its schedule. They aren't a yearly amount, so category totals show "goals: next ₹X in year". Your FI number, Road to FI and After FI include them.
- The tab shows how many goals are in your plan, what's next, the total in today's money, your FI year with and without goals, a chart of what you'd pay each year, and a warning when a school-fees line runs into college years.
- Your older savings goals (the `goals` table, with on-track tracking) are unchanged, under **Savings goals**.

## Planned Expenses
- **+ Add Item** asks for the item and which category it goes in: any of your categories, or a new one. Typing a category you already have (in any case, e.g. *insurance*) uses yours. Next time it suggests the category you used last.
- Every category has **+ Add to …**, including one that holds only premiums from Family & cover or rows from your goals (such as *Insurance*).
- **Category** on each of your own rows moves it to another category, or to a new one you type. Rows from Family & cover and Goals are changed on those tabs.
- Car, bike, home, travel and similar insurance you add yourself isn't flagged as possibly paying a Family & cover premium, even in the same category.

## Family & cover
A tab for who's in your family, how they're covered, and money set aside for emergencies. It's saved in your account as two new tables, `family` and `policies`, with emergency choices kept in your settings.
- **Your family**: name, relation (you, spouse, child, parent, sibling, HUF), birth year, whether they earn (and which Future-tab income rows are theirs), and whether they're a separate taxpayer. Names show up as holding owners. Your own birth year is your age everywhere. If holdings already have owners, **Start from your holdings' owners** adds them.
- **Health cover**: policies (family floater, individual, top-up or super top-up with its deductible, employer group) and who each covers. Each person's base and top-up cover is listed with checks: not covered (seniors can now buy at any age); employer-only cover that ends when you stop working, so buy your own at least 3 years before because of waiting periods; and a top-up without a base cover. Premiums marked **Add to my plan** become rows in your plan, rising each year (10% by default), for life. They sit in one of your own Planned Expenses categories, chosen on the policy (default: your *Insurance* category). There they're read-only, named with who's insured, with the type, cover, end year and renewal month underneath. **Add to my plan** follows the type (on for health, off for term and others) until you change it. If a premium may already be inside a line you made yourself (such as *Life Term Insurance*), Vault asks: take it off that line, keep the premium out of the plan, or keep both. An employer cover can carry what your own cover would cost, which is added from the year after you stop working (following the FI stop year).
- **Life cover (term)**: for each earner, the smallest payout that keeps your own plan from running short if their income stopped this year (their work income and new investing stop; everyone else's income and all family expenses continue; loans are paid off). It's shown against the term cover held, with a warning if a policy ends before you reach FI.
- **Accident, disability & critical illness**: the same policy list, with the income-loss need shown against accident and disability cover (term cover pays only on death).
- **Emergency money**: an emergency fund target (months of spending, 6 by default) and a parents' health reserve (₹ per parent, for co-pays, medicines and costs before and after a hospital stay). Tick which holdings hold each. Both still count toward FI.

General information from your own numbers, not financial or insurance advice.

## Investments tab
Every holding, grouped by category (Equity, FD, Gold, Savings, Retirement, your own categories, then Other):
- **Category header**: what the category is worth, how much went in, the gain, its share of the total, and what you add to it each month and year (plus any different amount from next year, the step-up and the end year). **+ Add to …** starts a new holding in that category.
- **Open or close a category** by clicking its name; **Expand all** and **Collapse all** do every category at once. The header figures stay visible when a category is closed.
- **Search** by fund name, account (Self, HUF), category, term or anything in the notes, such as an ISIN. Several words must all match. Categories with no match hide, closed ones that match open, and a line shows how many holdings match, what they're worth and what they add a month. Esc clears it.
- **Each holding**: account, invested, current value, gain, Return % (grey = the category's default from Settings), and **Monthly / Annual** amounts you can change right there (Monthly × 12 = the holding's Annual contribution, which your plan uses). ✎ edits the holding and 🗑 deletes it.

The By Asset Class chart and *Contributions & returns by year* (▶ for a different amount in one year or from a year on) are below.

## After FI: how to pull your money (Future tab)
Once you stop working, how much to take out each year, from which category, and in what order. It uses the same plan and stop year as the FI card, so the numbers match. If you don't reach FI, it starts after your work income ends.
- **Your first year after FI**: what you spend, the income still coming (rent, pension), how much to pull (in total and per month), the split by category, and the tax on what you sell.
- **How to pull**, step by step: use income first, then sell in your plan's order; once a year, move that year's amount to savings and pay yourself monthly (or use an SWP); keep 2–3 years of pulls in FD, savings or bonds for bad market years; when PF/NPS unlocks and equity moves to FD; tax basics.
- **Which order works best for you**: *A bit of everything*, *FD & savings first*, *Equity first*, *Tax-smart* and *Buckets*, each with its FI year, how long the money lasts, what's left to use at the end, and the tax after FI. The best one is marked (earliest FI, then longest-lasting, then most left). Click one to preview it (nothing is saved); **Use this order in my plan** saves it, and the FI card offers Undo. It's the same setting as FI details → *Spend first*. **Check each in good and bad years** runs 150 random futures for every order (markets up and down) and shows the chance each one never runs short; the highest is marked *safest in bad years*.
- **Year by year**: a chart and a table showing what you spend, income, the pull from each category, tax and money left. PF/NPS unlocks and any shortfall are marked. Switch between *A year* and *A month*, and between *Actual ₹* and *Today's ₹* (inflation taken out).

General information from your own plan, not financial advice.

## Buckets and tax by person
Set in FI details on the Future tab (*Spend first* → *Buckets*):
- **Cash** (savings, 2 years of spending by default) pays for each year. **Steady** (FD or bonds, 5 years) tops Cash back up every year. **Growth** (equity, gold, the rest) refills Steady, tax-smart, but only after a good year: when equity isn't down and isn't more than 10% below its best. In a bad year nothing is sold from equity and Steady carries you, so you don't sell low.
- Cash and Steady together never take more than half your money, so most of it keeps growing.
- Over your last working years (5 by default), equity is moved into Steady a bit at a time, only in good years, so the buckets are full when you stop.
- All four numbers (Cash years, Steady years, years to fill before you stop, how far below its best counts as a bad year) can be changed.
- **Tax each person separately** and **Book tax-free gains every year** are explained under *Tax* above. With them on, the Investments tab's **Tax-free gains to book before 31 March** card shows, for each person, which holdings to sell and buy back and how much (up to ₹1.25L of gains each; Vault doesn't know when you bought, so only units held more than a year count, and gains already booked this year aren't known).

General information from your own plan, not financial or tax advice. Check with your CA.

## Investment Mix Simulator (Future tab)
Split your monthly investing across your categories and see when you'd reach FI, or let Vault find the best split.
- **Budget**: monthly amount, from which January, yearly step-up. It starts at what your plan puts in that year.
- **Sliders** per category (the ones your plan puts money into, plus bonds; change them under *Categories and limits*). Moving one moves the others so the total stays the same. Limits start at gold ≤ 15% and bonds ≤ 25% of new money; set Retirement's minimum to the PF taken from your salary.
- **Live results**:
  - your FI year with expected returns;
  - the first year with at least an **85% chance** of never running short (random markets, stopping then);
  - **stable money** when you stop (years of expenses in low-swing money you can use, like FD and bonds);
  - how much new money is guaranteed or locked until 60.
- **Find the best mix** tries every split in 5–25% steps within your limits (about 10 seconds). It checks the most promising ones with random markets and picks the **earliest FI with at least an 85% chance and 3 years of expenses in stable money**. It then shows, compared with **your split now**:
  - **Each month: your split → best for you**, one pair of bars per category (grey now, green best);
  - **Chance your money lasts, if you stop after…**, bars for each year with the 85% target as a dashed line (the first year a bar reaches it is the FI year);
  - **Side by side**: your split, Best for you, Fastest and Steadiest, with FI year, chance, money and stable money at the same year, and each category's monthly amount with ↑/↓ changes.

  If the best split is only a couple of points better than yours, it says so: that's within the variation of the random runs. It also tests whether moving new equity and gold money into stable options in the last years before FI raises the chance.
- **Use this mix** writes "from this year on" amounts into your plan (you'll see them on the Investments tab), with **Undo**. Nothing changes until you press it.

The Monte Carlo now moves categories partly together, as markets do: equity in step with the market, gold on its own. That makes the chance a little more realistic, so it can come out lower than before.

## FI Rule of Thumb
The FI card's details have a **withdrawal rate** and **years of expenses** setting, linked (4% = 25×, 3.5% = 28.6×, 3% = 33.3×). The rule-of-thumb figure (years × this year's expenses) is shown next to *FI Number Today* on the Future tab and the Dashboard. Your FI number itself still comes from the year-by-year plan.

## Road to FI (Dashboard)
Under the FI numbers, the **Road to FI** chart shows, year by year (values at the end of each year):
- **Money you can use** (green line), from your plan as entered;
- **Needed to stop that year** (red dashed line): what you'd need at the end of that year to stop working then and never run short, the same test as *FI Number Then*. It's drawn for your working years only;
- **What you put in** (stacked bars, right-hand scale): each investment category's yearly contribution, including year-by-year changes and step-ups.

Where the lines meet is your FI year, marked on the chart. Above it: when you're free to stop, what you'd have against what you'd need then, and how much you'll put in. The legend gives each category's total. It's worked out by the same engine as the FI card, and only again when your plan changes.

## Silver and Mutual Funds at Today's Price
Like gold (`js/markets.js`):
- **Silver**: holdings whose category or name says "silver" are valued by weight from their notes ("1 kg 999", "500 g 925", "10 tola"; purity 999 by default, 925 for jewellery) at the international silver price in rupees (the same daily feed as gold) plus India's import duty (15% since 13 May 2026, editable), or your own rate per gram.
- **Mutual funds**: a holding whose notes have the fund's **ISIN** and **units** ("125.5 units INF879O01027") is valued at units × the latest NAV from [mf.captnemo.in](https://mf.captnemo.in) (public, CORS-enabled, AMFI data). Refreshed when older than 6 hours, or with **↻ Refresh prices**.
- **Gold and silver ETFs and funds** (GOLDBEES, SILVERBEES, a gold FoF): priced like any fund, from their ISIN and units ("500 units INF204KB17I5"), never by weight. File them under **Gold** or **Silver** so your plan taxes and spends them as gold or silver, not equity. The Gold and Silver cards show them as their own **ETFs & funds** tile beside physical metal (a card with only ETFs shows just that). A gold or silver fund filed under another category, e.g. Equity, is pointed out on the card with a **Move to Gold / Silver** button. The *Tax-free gains to book* card never picks them, since gold isn't equity for tax. Multi-asset funds and funds holding both metals stay as they are.
- The **Dashboard** shows the **Gold**, **Silver** and **Mutual funds** cards side by side in one row, with the key numbers only (the holdings themselves stay on the Investments tab). The Mutual funds card also shows worth today, invested and gain, plus **one tile per account** from each fund's **Owner** (for example Self or HUF), with that account's value, invested and gain %. Gain counts only funds with an *Invested* amount. Prices are kept with your settings so they show offline. Stocks aren't priced yet (no free browser-friendly source without a key).

## Simple Mode: Suggestions and Your Savings
- **Your savings never change by themselves.** When something could change a bank balance (spending, money in, investing, buying gold or fund units, a refund), the check card asks: "Did this come out of your savings?" (or "Did it go into your bank?") with a button for each savings account and **Leave savings as is**. *Yes, save it* stays off until you answer. It's answered for you only when your sentence says it: "by card", "cash", "from HDFC savings", "into my bank". Nothing else is added on the side.
- **Quick starts** when the box is empty: Add gold, Add mutual fund, Update cash, Spent, Money came in, Update a loan, Ask.
- **Suggestions as you type**: the first letters offer how to start ("a" → Added, Add gold, Add mutual fund, Ask; "g" → Gold; "i" → Invested). Then:
  - investing: your accounts first (Self · HUF) when you have many holdings, then that account's funds;
  - a fund: its units and latest NAV, amounts (including your monthly SIP), "50 units", then "at NAV ₹… (latest)" or "at my NAV…" for the price you paid;
  - gold: today's rate, grams, 22K/24K, coin or jewellery, and the price at today's rate;
  - a new fund: your accounts, amounts and its ISIN;
  - spending: common categories, then card or cash; money in: salary, bonus, interest…
  Tapping one adds it to your sentence, so you can keep typing or talking.
- **A preview line** under the box (and while you speak) says what saving would do, e.g. "Added ₹5,000 to HUF Parag Parikh · 2,200 units → 2,250 units · I'll ask if it came from savings".
- **Follow-up questions** instead of "didn't catch that": "bought gold" asks how many grams; "bought gold for 50,000" asks how many grams that bought (with ≈ grams at today's rate); "SIP in HUF Parag Parikh" asks how much (an amount or units). Type, tap or speak the answer and it joins your sentence.
- **Your NAV**: "invested 25,000 in HDFC Mid Cap at NAV 98" buys units at your price; "bought 50 units … at NAV 99.5" works out what you paid.

## Mutual Funds in Simple Mode
Simple mode understands part of a fund's name and its **Owner**, and asks when a sentence fits more than one fund (the account first when there are many):
- **Money in**: "SIP 5,000 in HUF Parag Parikh", "invested 25,000 in HDFC Mid Cap". For a fund priced daily, the money buys units at the latest NAV and the units in its notes go up, so the next price update keeps it.
- **Units**: "bought 50 units of HDFC Mid Cap for 5,000", "HDFC Mid Cap is 3,000 units". A fund priced daily can't be given a typed value; say its units instead.
- **A fund's ISIN** points straight at it: "SIP 10,000 in INF179K01XQ0".
- **New fund**: "new HUF mutual fund Axis Bluechip 50,000 INF846K01DP8" (owner HUF, named like your other HUF funds; the units are worked out once its price is in), or "bought 500 units of INF846K01DP8 Axis Bluechip for 50,000". Without an ISIN it's added at the amount you say, and isn't priced daily.
- **Questions**: "How much are my mutual funds worth?" gives the total and each account.
- **ETFs by name**: "bought 500 goldbees for 51,000" or "Ruby bought 300 silver bees for 42,000" (GOLDBEES and SILVERBEES need no ISIN); "bought goldbees for 51,000" works out the units at today's NAV. Any other ETF works with its ISIN: "bought 200 units of INF… HDFC Gold ETF for 20,000". A fund named by its ISIN is always counted in units, even with "gold" in its name, and a gold or silver ETF or fund goes under **Gold** or **Silver**.

## Credit Card Statement Parsing

Drop a PDF in the **Statements** tab. The parser auto-detects the bank:

| Bank | Format detected |
|---|---|
| ICICI | "ICICI Bank" / "Emeralde Private Metal" |
| SBI | "SBI Card" / "sbicard.com" |
| Axis | "Axis Bank" / "Airtel Axis" |

Transactions are extracted, auto-categorized via merchant rules, and shown for review before import. Generic CSV upload is also supported for any other bank.

## Privacy

- Your data is stored in Firestore under your Google account. The rules in `firestore.rules` let each signed-in person read and write only their own data. Nothing is kept in the browser: no localStorage, no offline database, and the sign-in is in memory only.
- Network calls: Firebase (Google sign-in and Firestore), CDNs for Chart.js, PapaParse and pdf.js, and a daily gold price download (no data sent).
- The seed data shipped in this repo is **sample data only** — replace with your own via the UI or by editing CSVs.

## Tech Stack

- Vanilla HTML / CSS / JS — no build step, no framework
- [Chart.js](https://www.chartjs.org/) for visualizations
- [PapaParse](https://www.papaparse.com/) for CSV parsing
- [pdf.js](https://mozilla.github.io/pdf.js/) for credit card PDF extraction
- All via CDN — no `npm install` needed

## Roadmap ideas (open to PRs)

- Goal-allocation linking — which investment bucket funds which goal
- Tax efficiency dashboard — 80C, 80D, 80CCD(1B) utilization tracker
- XIRR per asset class (vs current value)
- Spend anomaly detection (statistical outliers vs trailing 12-month avg)
- Insurance adequacy check (term + health coverage scoring)
- Asset rebalancing recommender ("you're 65% RE — sell ₹X to hit 50% target")
- Loan prepayment what-if calculator
- Multi-currency support
- Family/shared mode (multiple users on one dashboard)

## Privacy & Security

- Each person's data lives in their own `users/{uid}` area in Firestore, protected by `firestore.rules`. Whoever owns the Firebase project can see the data in the Firebase console, so use your own project for your own money.
- The Firebase web config in `js/firebase-config.js` is not a secret; access is controlled by the rules.
- This repo contains **only sample data**. Your real numbers are in your Firebase account, never in the repo.

## License

MIT — do whatever you want with it.

## Status

Experimental / personal-use. Built with [Claude Code](https://claude.com/claude-code) as a long-form coding exercise. PRs welcome but not actively maintained.
