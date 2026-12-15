# Vault — Personal Wealth OS

> A static, browser-only personal finance + retirement planning dashboard. No server. No account. No cloud. No telemetry. Open `index.html` and go.

**🌐 Live demo:** [toysrlife.github.io/vault](https://toysrlife.github.io/vault/) · **📂 Repo:** [github.com/ToysRLife/vault](https://github.com/ToysRLife/vault)

---

All data lives in your browser's localStorage; CSV import/export keeps your master files on disk. The seed data shipped here is **sample/example** — replace with your own via the UI or by editing CSVs.

## Highlights

- **Simple mode** — one screen and one box: type or say what happened in plain English ("spent 500 on vegetables", "home loan left is 18 lakh") and Vault shows a check card before saving. Rule-based and fully in your browser; switch back to the detailed app anytime

- **Net Worth Dashboard** with investor-grade KPIs: Liquid Net Worth, Debt-to-Asset Ratio, Months of Runway, Savings Rate, FI (Financial Independence) Coverage
- **Path to Financial Independence** panel: FI Number (25× annual expense), Years to FI, FI Year + age, gradient progress bar
- **Liquidity Ladder**: classify investments into Emergency / Short / Medium / Long buckets with rebalancing insights
- **Gold by weight**: write the grams in a gold holding's notes ("50 g 22K", "12 units" for SGB) and Vault shows total grams and values them at today's gold rate (international price + India import duty, or your jeweller's rate)
- **Savings accounts**: add bank balances as Investments holdings with Category = Savings (or the **+ Savings Account** button); they get their own Future row at a savings interest rate and count toward liquid net worth
- **Future Projection** with year-by-year segments (income, investments, expenses) and per-year overrides
- **Real-return toggle**: switch projection between nominal and today's purchasing power
- **Monte Carlo Simulation**: 200 random paths with per-asset-class volatility, success rate, percentile fan chart, automatic diagnostics + fix suggestions
- **Retirement milestones**: Equity → Debt rebalance year, PF/NPS unlock at age 60 with regulatory 60/40 split into Pension Annuity
- **Goals tracker**: time-bound milestones (retirement, education, home, etc.) with on-track status and required-contribution math
- **Plan vs Actual** with monthly/annual view modes and editable Actual cells (per-period overrides)
- **Expenses** with monthly/yearly/category filters and trend charts
- **Statement upload**: auto-detects ICICI, SBI, Axis credit card PDFs and extracts transactions
- **Master categories**: pickable from dropdowns when adding transactions; full CRUD in Settings
- **Light & Dark theme** with smooth transitions
- **Mobile-friendly**: slide-out drawer nav via hamburger menu

## Quick Start

### Option A — Just try the live demo
Open **https://toysrlife.github.io/vault/** — no install, no signup. Seed data loads instantly. Click around. All edits stay in *your* browser only.

### Option B — Run it locally
1. Clone or download this repo
2. Open `index.html` in any modern browser (Chrome, Edge, Firefox, Safari)
3. Seed data auto-loads on first visit
4. Click **Settings → Load Seed Data** anytime to reset to defaults
5. Use **Settings → Export All CSVs** to back up your data to disk
6. Use **Import All CSVs** to restore from disk

### Option C — Self-host as your own private dashboard
1. Fork this repo
2. Enable GitHub Pages (Settings → Pages → Source: `Deploy from a branch` → `main` / root)
3. Your private copy is now live at `https://<your-username>.github.io/vault/`
4. Use Import/Export CSVs to roundtrip your real data without committing it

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
- On first run, app loads sample seeds from `js/seed-data.js` (works without a server).
- Edits are saved to `localStorage` continuously.
- `Settings → Export All CSVs` writes your current state to disk as CSV downloads.
- Bumping `SEED_VERSION` only **adds** missing sections; never overwrites your data.

### Projection Engine
- Each investment segment has its own ROI, volatility, contribution schedule, and current balance.
- Investment segments are fed by holdings: **Current Balance** = total current value and **Annual Contribution** = total *Annual Contrib* of the Investments-tab holdings in that category (Equity, FD, Gold, Retirement, Savings, Business) or of all Real Estate properties. Until a category has any Annual Contrib entered, its Future row keeps its previously saved plan value (highlighted amber).
- Investment segments with no holdings behind them (custom categories, Pension Annuity) are edited directly on the Future tab.
- Net worth = sum of investment balances over time.
- Income and expenses are tracked separately (income assumed already allocated to investments + expenses).
- Cash-flow shortfalls (income < expenses + contributions) draw proportionally from balances.
- Per-year overrides let you lock specific year values for what-if scenarios.

### Monte Carlo
- 200 simulations with normal-distribution returns per segment.
- Default volatility: Equity 18% · Gold 15% · FD 2% · Real Estate 8% · Retirement 4% · Business 30%.
- Reports success rate (% staying positive through horizon), 10th/50th/90th percentile outcomes, and auto-generated fix suggestions when the plan is fragile.

### Retirement Milestones
- **Equity → Debt rebalance year**: at the chosen year, all Equity moves to FD (kills sequence-of-returns risk post-retirement).
- **PF/NPS unlock year** (default age 60): regulatory 60/40 split — 60% to FD, 40% to a Pension Annuity segment.
- Both apply in deterministic projection and Monte Carlo.

## Simple Mode

Click **Switch to Simple mode** (sidebar) or **Simple mode** (phone top bar). You can also open `index.html?simple`. Vault remembers the mode you used last.

Type or tap the mic (voice uses your browser's speech-to-text; English, India) and say things like:

| You say | What Vault does |
|---|---|
| "Spent 500 on vegetables" · "Paid 1200 for petrol by card" | Adds a transaction (Grocery › Vegetables, Fuel › Petrol…); money paid from the bank comes off your Savings balance |
| "Salary 1.25 lakh came" · "Got 5k bonus" | Logs it under **Money Received** (Income tab) and adds it to Savings |
| "Put 10k in SIP" · "Bought gold for 50k" | Adds to that holding and takes it out of Savings |
| "My savings is 1.5 lakh" · "Gold is now 6.5 lakh" · "House is worth 40 lakh" | Updates that balance (creates a Savings account if you have none) |
| "Home loan left is 18 lakh" · "Took a car loan of 5 lakh" | Updates or adds the loan |
| "My PF is 12,500 a month" · "Salary is 1 lakh per month" | Updates the Annual Contribution / monthly income used by the Future tab |
| "How much did I spend on food this month?" · "How much do I owe?" · "Can I buy a 50k phone?" | Answers from your data |

If something is missing it asks one question with tap buttons. Nothing is saved until you tap **Yes, save it**, and every save has **Undo**. The rules are plain JavaScript in `js/simple.js` — no AI, no server. In Chrome and Edge, the browser's speech-to-text may send audio to the browser maker's speech service; typing never leaves your device.

## Gold by Weight

For each gold holding (Category = Gold, or a name with Gold/SGB), put the weight in the notes:

- `50 g`, `50 gms`, `25g + 30g` (added up), `2 tola`, `1 kg`; for SGBs `12 units` (1 unit = 1 gram)
- purity: `22K`, `18 kt` or a hallmark (`916`, `750`, `999`); if missing, ornaments count as 22K and SGB / coins / bars as 24K

Vault then sets the holding's value to **grams × today's rate**. The Investments tab shows a Gold card with total grams, the rate and each holding's value; Simple mode shows grams in "See all" and answers "How much gold do I have?".

**Today's rate** is the international gold price in rupees from a free daily feed ([fawazahmed0/currency-api](https://github.com/fawazahmed0/exchange-api) on jsDelivr), plus India's import duty (default 15%, the rate since 13 May 2026; change it on the Gold card). It's checked when you open Vault, at most every 6 hours. Prefer your jeweller's price? Type it on the Gold card or say "gold rate is 12,500 per gram" in Simple mode; it's used until you switch back. The price download sends nothing about you. Offline, the last rate is kept.

## Credit Card Statement Parsing

Drop a PDF in the **Statements** tab. The parser auto-detects the bank:

| Bank | Format detected |
|---|---|
| ICICI | "ICICI Bank" / "Emeralde Private Metal" |
| SBI | "SBI Card" / "sbicard.com" |
| Axis | "Axis Bank" / "Airtel Axis" |

Transactions are extracted, auto-categorized via merchant rules, and shown for review before import. Generic CSV upload is also supported for any other bank.

## Privacy

- All data in your browser's localStorage. Nothing leaves your machine.
- The only network calls are to CDNs for Chart.js, PapaParse, and pdf.js, plus a daily gold price download (no data sent). To go fully offline, download those files to a local `lib/` folder and update the `<script>` src paths in `index.html`.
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

- All data in your browser's localStorage. Nothing leaves your machine.
- The only network calls are to public CDNs for Chart.js, PapaParse, and pdf.js, plus the daily gold price download (no data sent). To go fully offline, download those files into a local `lib/` folder and update the `<script>` src paths in `index.html`.
- This repo contains **only sample data**. Your real numbers stay in your browser.

## License

MIT — do whatever you want with it.

## Status

Experimental / personal-use. Built with [Claude Code](https://claude.com/claude-code) as a long-form coding exercise. PRs welcome but not actively maintained.
