/* =========================================================================
 * Finance Tracker - app.js
 * Data lives in your Firebase account after Google sign-in (js/cloud.js); nothing is
 * kept in the browser. CSV import/export to disk for portability.
 * ========================================================================= */
"use strict";

/* -------------------- Configuration -------------------- */
const STORAGE_KEY = "finance_tracker_v1";
const VERSION_KEY = "finance_tracker_seed_version";
const SEED_VERSION = 8; // bump only adds NEW sections / NEW taxonomy entries — never overwrites user data
const PDF_WORKER_SRC = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
if (typeof pdfjsLib !== "undefined") {
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
}

const SEED_FILES = {
  investments: "data/investments.csv",
  loans: "data/loans.csv",
  real_estate: "data/real_estate.csv",
  transactions: "data/transactions.csv",
  planned_budget: "data/planned_budget.csv",
  future_projections: "data/future_projections.csv",
  reward_targets: "data/reward_targets.csv",
  projection_segments: "data/projection_segments.csv",
  projection_segment_yearly: "data/projection_segment_yearly.csv",
  actual_overrides: "data/actual_overrides.csv",
  taxonomy: "data/taxonomy.csv",
  goals: "data/goals.csv",
  family: "data/family.csv",
  policies: "data/policies.csv",
  family_goals: "data/family_goals.csv",
  income_received: "data/income_received.csv"
};

const COLORS = [
  "#8b5cf6","#06b6d4","#10d9a3","#fbbf24","#f43f5e",
  "#ec4899","#38bdf8","#84cc16","#fb923c","#a78bfa",
  "#22d3ee","#f97316","#facc15","#0ea5e9","#94a3b8"
];

/* Theme + topbar */
function setTheme(theme) {
  document.body.setAttribute("data-theme", theme);
  if (window.VaultCloud) VaultCloud.setPref("theme", theme);   // saved in your account, not the browser
  // re-render the active tab so charts pick up new colors
  const active = $(".nav-item.active");
  if (active) renderTab(active.dataset.tab);
}
function initTheme() {
  const stored = document.body.getAttribute("data-theme") || "dark";   // your saved theme is applied after sign-in
  document.body.setAttribute("data-theme", stored);
  const toggleHandler = () => {
    const next = document.body.getAttribute("data-theme") === "dark" ? "light" : "dark";
    setTheme(next);
  };
  ["#theme-toggle", "#theme-toggle-mobile"].forEach(sel => {
    const el = $(sel); if (el) el.onclick = toggleHandler;
  });
}

const TAB_TITLES = {
  "dashboard":   { title: "Dashboard",       sub: "Your financial overview" },
  "investments": { title: "Investments",     sub: "All holdings across asset classes" },
  "loans":       { title: "Loans",           sub: "Outstanding debt & EMIs" },
  "real-estate": { title: "Real Estate",     sub: "Properties & valuations" },
  "expenses":    { title: "Expenses",        sub: "Transactions, trends, categories" },
  "planned":     { title: "Plan vs Actual",  sub: "Budget adherence & insights" },
  "statements":  { title: "Statements",      sub: "Upload PDF & CSV statements" },
  "projections": { title: "Future",          sub: "Long-term wealth projection" },
  "settings":    { title: "Settings",        sub: "Data storage, import & export" }
};
function updateTopbarTitle(tab) {
  const t = TAB_TITLES[tab] || { title: "", sub: "" };
  const titleEl = $("#topbar-title");
  const subEl = $("#topbar-sub");
  if (titleEl) titleEl.textContent = t.title;
  if (subEl) subEl.textContent = t.sub;
}

/* Merchant -> Category auto-classification (extend as you learn) */
const MERCHANT_RULES = [
  { match: /CHAI POINT|BRIMS|BURRITO|DHYAN DISHES|MC DONALDS|MCDONALD|STARBUCKS|CCD|BARBEQUE|HALDIRAM|DOMINOS|PIZZA|SWIGGY|ZOMATO|DISTRICT DINING/i, cat: "Dining", sub: "Restaurant" },
  { match: /AIRTEL PAYMENTS BANK|AIRTEL DTH|AIRTEL FIBER|AIRTEL BROADBAND/i, cat: "Utility", sub: "Mobile/Broadband" },
  { match: /BBPS PAYMENT RECEIVED|PAYMENT RECEIVED|CASHBACK CREDIT|CC CASHBACK|INTEREST CHARGE REVERSAL|LATE PAYMENT FEE REVERSAL|GST REVERSAL/i, cat: "Reversal", sub: "Credit/Cashback" },
  { match: /FUEL|PETROL|HPCL|IOCL|BPCL|SHELL/i, cat: "Fuel", sub: "Petrol" },
  { match: /AIRASIA|INDIGO|VISTARA|AKASA|AIR INDIA|SPICEJET|MAKEMYTRIP|YATRA|GOIBIBO|EASEMYTRIP|CLEARTRIP/i, cat: "Travel", sub: "Flights" },
  { match: /CLUB MAHINDRA|MARRIOTT|TAJ|OYO|HYATT|HILTON|RADISSON|AIRBNB|OBEROI/i, cat: "Travel", sub: "Hotels" },
  { match: /DCC FEE|FOREX|IGST-CI/i, cat: "Travel", sub: "Forex Fee" },
  { match: /BOOKMYSHOW|PVR|INOX|NETFLIX|HOTSTAR|PRIME VIDEO|SPOTIFY|YOUTUBE/i, cat: "Entertainment", sub: "Media" },
  { match: /GAME THEORY/i, cat: "Entertainment", sub: "Gaming Cafe" },
  { match: /POLICYBAZAAR/i, cat: "Insurance", sub: "General", note: "Large amounts may be ULIP - confirm" },
  { match: /ICICI ?LOMBARD|HDFC ERGO|BAJAJ ALLIANZ|TATA AIG|RELIANCE GENERAL/i, cat: "Insurance", sub: "General" },
  { match: /GANESH MEDICAL|APOLLO PHARMACY|MEDPLUS|1MG|NETMEDS/i, cat: "Medical", sub: "Pharmacy" },
  { match: /REWARD 360 GLOBAL SERV/i, cat: "Uncategorized", sub: "Reward 360 - verify" },
  { match: /ZUDIO|MYNTRA|AJIO|FLIPKART|AMAZON|MAX|RELIANCE TREND/i, cat: "Shopping", sub: "Apparel" },
  { match: /GOODGUDI|BIG BAZAAR|RELIANCE FRESH|MORE|DMART|BIGBASKET|BLINKIT|ZEPTO|INSTAMART/i, cat: "Grocery", sub: "Retail" },
  { match: /SCHOOLAY|SCHOOL|SHIKSHA|BYJU|EDUREKA/i, cat: "Education", sub: "School" },
  { match: /GYM|FITNESS|GYMNASTIC|YOGA|ZUMBA|CULT/i, cat: "Education", sub: "Fitness" },
  { match: /CRED|DREAMPLUG/i, cat: "Misc", sub: "CRED" },
  { match: /UBER|OLA|RAPIDO|METRO|IRCTC/i, cat: "Travel", sub: "Local Transport" },
  { match: /AIRTEL|JIO|VI |VODAFONE|BSNL/i, cat: "Utility", sub: "Mobile" },
  { match: /BBPS|RENT|HOUSE RENT/i, cat: "Rent", sub: "House Rent" },
];

/* -------------------- State -------------------- */
const appData = {
  investments: [],
  loans: [],
  real_estate: [],
  transactions: [],
  planned_budget: [],
  future_projections: [],
  reward_targets: [],
  projection_segments: [],
  projection_segment_yearly: [],
  actual_overrides: [],
  taxonomy: [],
  goals: [],
  nw_snapshots: [],
  family: [],            // the people in your family (Family & cover tab, js/family.js)
  policies: [],          // health, term, accident, disability, critical illness policies
  family_goals: [],      // college, weddings, car, renovation, parents' health… paid by your plan (Goals tab, js/goals.js)
  income_received: [],   // money that actually came in (logged from Simple mode or the Income tab)
  activity_log: [],      // Simple mode's "What happened lately" list (kept in the browser, not exported)
  gold_rate: {},         // today's gold price + your own rate / import duty (js/gold.js); silver and fund NAVs (js/markets.js)
  assumptions: {
    return_pct: 8,
    inflation_pct: 6,
    annual_expense: 2700000,
    years: 30,
    rebalance_year: 2049,        // Year to shift Equity → FD (default age 60)
    nps_unlock_year: 2049,        // Year PF/NPS unlocks (age 60)
    nps_annuity_pct: 40           // % of NPS that goes to Pension Annuity (NPS Tier-1 rule)
  }
};

const charts = {}; // chartId -> Chart instance

// Empty starting state, used when signing in, signing out or starting sample data
const APPDATA_DEFAULTS = JSON.parse(JSON.stringify(appData));
function resetAppData() {
  const fresh = JSON.parse(JSON.stringify(APPDATA_DEFAULTS));
  Object.keys(fresh).forEach(k => { appData[k] = fresh[k]; });
}

/* -------------------- Utilities -------------------- */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

const fmtINR = (n, opts = {}) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  const decimals = opts.decimals !== undefined ? opts.decimals : 2;
  const lakhs = Number(n) / 100000;
  const sign = lakhs < 0 ? "-" : "";
  const abs = Math.abs(lakhs);
  const formatter = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  return sign + "₹" + formatter.format(abs) + "L";
};
// Thousands formatter for monthly-scale numbers
const fmtK = (n, decimals = 2) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  const k = Number(n) / 1000;
  const sign = k < 0 ? "-" : "";
  const abs = Math.abs(k);
  const formatter = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  return sign + "₹" + formatter.format(abs) + "K";
};
// Scaled: L for annual, K for monthly/otherwise
const fmtScale = (n, scale) => scale === "L" ? fmtINR(n) : fmtK(n);

const fmtPct = (n, decimals = 1) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  return n.toFixed(decimals) + "%";
};

const monthKey = (dateStr) => {
  const d = new Date(dateStr);
  if (isNaN(d)) return "";
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
};
const yearKey = (dateStr) => {
  const d = new Date(dateStr);
  if (isNaN(d)) return "";
  return String(d.getFullYear());
};
const monthLabel = (key) => {
  const [y, m] = key.split("-");
  return new Date(parseInt(y), parseInt(m) - 1, 1).toLocaleString("default", { month: "short", year: "numeric" });
};

const toast = (msg, type = "ok") => {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (type !== "ok" ? " " + type : "");
  setTimeout(() => t.classList.remove("show"), 2600);
};

const escapeHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
  "&": "&amp;","<": "&lt;",">": "&gt;",'"': "&quot;","'": "&#39;"
}[c]));

const nextId = (collection) => {
  if (!collection.length) return 1;
  return Math.max(...collection.map(r => parseInt(r.id) || 0)) + 1;
};

/* ---- Taxonomy helpers ---- */
function getTaxonomy(type) {
  return Array.from(new Set(
    (appData.taxonomy || []).filter(t => t.type === type).map(t => t.name)
  )).sort((a, b) => a.localeCompare(b));
}
function getCategories() { return getTaxonomy("category"); }
function getCards() { return getTaxonomy("card"); }

// Predefined investment dropdown values
const INVESTMENT_TERMS = ["Short Term", "Mid Term", "Long Term", "Retirement"];
const INVESTMENT_CATEGORIES = ["Equity", "FD", "Gold", "Retirement", "Savings", "Business", "Real Estate"];
// One-line help shown under specific fields in the Add/Edit modal
// Friendlier names for some fields in the edit form
const FIELD_LABELS = {
  "investments.expiry": "Matures (year)",
  "investments.lock": "Can you use it before it matures?",
  "investments.contrib_until": "New money until (year)",
  "investments.tax_free": "Tax-free at maturity?",
  "investments.goal_id": "Set aside for (family goals)"
};
// Suggested maturity settings from a holding's name (you can change them)
function holdingSuggestion(name) {
  const n = String(name || "");
  if (/sukanya|\bssy\b/i.test(n)) return { lock: "ssy", tax_free: "yes", hint: "SSY: deposits for 15 years from opening, half can be used from age 18 for education, and it matures 21 years after opening. Tax-free. Set “New money until” to the opening year + 15." };
  if (/\bppf\b|public provident/i.test(n)) return { lock: "maturity", tax_free: "yes", hint: "PPF: locked for 15 years from opening (it can be extended), tax-free at maturity." };
  if (/\bsgb\b|sovereign gold/i.test(n)) return { lock: "", tax_free: "yes", hint: "SGB: matures 8 years after issue and can be redeemed early after 5. The gain at maturity is tax-free only if you bought in the RBI issue and held it throughout; otherwise set Tax-free to No." };
  if (/\bnsc\b|national savings cert|\bkvp\b|kisan vikas/i.test(n)) return { lock: "maturity", tax_free: "", hint: "Locked until it matures; the interest is taxable." };
  if (/\bfd\b|fixed deposit|\brd\b|recurring deposit/i.test(n)) return { lock: "", tax_free: "", hint: "An FD can be broken early with a small penalty, so “Any time” fits. Pick a goal if it's for one." };
  return null;
}
const FIELD_HINTS = {
  "investments.expiry": "The year it matures, e.g. 2036. With a lock or a goal below, your plan uses it.",
  "investments.goal_id": "Money set aside pays the first goal in its years, then what's left pays the next one. It isn't spent on anything else; after the last goal, what's left becomes money you can use.",
  "investments.category": "Savings = bank savings account (current value = balance). Each category feeds its own row on the Future tab. Add more in Settings → Investment categories.",
  "investments.return_pct": "Expected return a year, in %. Leave blank to use the category's default from Settings → Investment categories.",
  "investments.notes": "To value it at today's price, add: gold “50 g 22K” · silver “1 kg 999” · mutual fund “125.5 units INF879O01027” (the ISIN is on your statement).",
  "investments.annual_contribution_lakh": "How much you add this year, in lakhs (₹10,000/month = 1.2). From next year it grows by the category's SIP step-up. For other amounts in later years, use ▶ under “Contributions & returns by year” below the holdings.",
  "real_estate.annual_contribution": "₹ added to this property's value each year, e.g. home-loan principal repaid. Feeds the Future tab."
};
function getInvestmentOwners() {
  const owners = new Set();
  (appData.investments || []).forEach(inv => { if ((inv.owner || "").trim()) owners.add(inv.owner.trim()); });
  (appData.real_estate || []).forEach(re => { if ((re.owner || "").trim()) owners.add(re.owner.trim()); });
  (appData.family || []).forEach(m => { const n = m.relation === "self" ? "Self" : String(m.name || "").trim(); if (n && ![...owners].some(o => o.toLowerCase() === n.toLowerCase())) owners.add(n); });
  return Array.from(owners).sort();
}
function getSubcategories(category) {
  const all = (appData.taxonomy || []).filter(t => t.type === "subcategory");
  if (category) {
    const matching = all.filter(t => (t.parent || "") === category).map(t => t.name);
    if (matching.length) return Array.from(new Set(matching)).sort((a, b) => a.localeCompare(b));
  }
  return Array.from(new Set(all.map(t => t.name))).sort((a, b) => a.localeCompare(b));
}
function addToTaxonomy(type, name, parent = "") {
  name = String(name || "").trim();
  parent = String(parent || "").trim();
  if (!name) return false;
  const exists = (appData.taxonomy || []).some(t =>
    t.type === type &&
    t.name.toLowerCase() === name.toLowerCase() &&
    (t.parent || "").toLowerCase() === parent.toLowerCase()
  );
  if (exists) return false;
  if (!appData.taxonomy) appData.taxonomy = [];
  appData.taxonomy.push({
    id: nextId(appData.taxonomy),
    type, name, parent, notes: ""
  });
  return true;
}

/* -------------------- Storage -------------------- */
// Every change is sent to your Firebase account (only the rows that changed); nothing is saved in the browser.
function saveAll() {
  if (window.VaultCloud) VaultCloud.schedule();
  updateStorageInfo();
}
// Data is loaded from your Firebase account after sign-in (js/cloud.js).
function loadAll() { return false; }
function updateStorageInfo() {
  const st = window.VaultCloud ? VaultCloud.statusText() : { short: "", long: "" };
  const counts = `${appData.transactions.length} txns · ${appData.investments.length} investments · ${appData.loans.length} loans · ${appData.real_estate.length} properties`;
  const el = $("#storage-info");
  if (el) el.textContent = `${st.long} ${counts}`;
  const pill = $("#storage-info-pill");
  if (pill) pill.textContent = st.short;
}

/* -------------------- CSV I/O -------------------- */
function parseCSV(text) {
  const res = Papa.parse(text, { header: true, dynamicTyping: false, skipEmptyLines: true });
  return res.data;
}
function toCSV(rows, columns) {
  if (!rows.length) return columns.join(",") + "\n";
  return Papa.unparse({ fields: columns, data: rows.map(r => columns.map(c => r[c] !== undefined ? r[c] : "")) });
}
function downloadCSV(filename, csvText) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const CSV_SCHEMAS = {
  investments: ["id","entity","term","category","expiry","lock","contrib_until","tax_free","goal_id","invested_lakh","current_value_lakh","annual_contribution_lakh","return_pct","realized_profit_lakh","owner","client_id","policy_number","due_date","notes"],
  loans: ["id","category","outstanding","end_year","emi","notes"],
  real_estate: ["id","property","address","owner","purchase_year","acquired_cost","current_value","outstanding_loan","monthly_rent","annual_contribution","notes"],
  transactions: ["id","date","merchant","amount","category","subcategory","card","source_statement","notes"],
  planned_budget: ["id","category","subcategory","monthly","annual","payment_mode","notes"],
  future_projections: ["id","year","age","phase","total_assets_lakh","annual_expense_lakh","annual_income_lakh","net_change_lakh","locked","notes"],
  reward_targets: ["id","category","best_card","monthly_spend","reward_rate_pct","annual_reward_target"],
  projection_segments: ["id","name","type","monthly_amount","annual_amount","yoy_growth_pct","return_pct","start_year","end_year","current_balance","category","contrib_source","notes"],
  projection_segment_yearly: ["id","segment_id","year","annual_amount","return_pct","carry","growth_pct","notes"],
  actual_overrides: ["id","period","category","amount","notes"],
  taxonomy: ["id","type","name","parent","notes"],
  goals: ["id","name","target_year","target_amount","current_allocation","monthly_contribution","expected_return_pct","priority","linked_segment","notes"],
  nw_snapshots: ["id","date","net_worth","total_assets","total_liabilities","notes"],
  income_received: ["id","date","source","amount","account","notes"],
  family: ["id","name","relation","birth_year","earns","earns_until","income_ids","taxpayer","notes"],
  policies: ["id","type","plan_type","name","insurer","cover_lakh","deductible_lakh","members","premium","premium_growth_pct","renewal_month","start_year","end_year","in_plan","after_work_premium","nominee","plan_category","notes"],
  family_goals: ["id","kind","name","member_id","birth_year","start_age","years","first_year","every_years","last_year","last_age","cost_lakh","inflation_pct","resale_pct","in_plan","plan_category","notes"]
};

function exportTable(name) {
  const csv = toCSV(appData[name], CSV_SCHEMAS[name]);
  downloadCSV(name + ".csv", csv);
  toast("Exported " + name + ".csv");
}
function importTable(name, file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const rows = parseCSV(e.target.result);
    if (!rows.length) { toast("No rows in CSV", "error"); return; }
    // Coerce numeric fields
    coerceNumeric(name, rows);
    appData[name] = rows;
    saveAll();
    renderAll();
    toast("Imported " + rows.length + " rows into " + name);
  };
  reader.readAsText(file);
}
function coerceNumeric(name, rows) {
  const numFields = {
    investments: ["invested_lakh","current_value_lakh","annual_contribution_lakh","return_pct","realized_profit_lakh","contrib_until"],
    loans: ["outstanding","emi","end_year"],
    real_estate: ["acquired_cost","current_value","outstanding_loan","monthly_rent","annual_contribution","purchase_year"],
    transactions: ["amount"],
    planned_budget: ["monthly","annual"],
    future_projections: ["year","age","total_assets_lakh","annual_expense_lakh","annual_income_lakh","net_change_lakh"],
    reward_targets: ["monthly_spend","reward_rate_pct","annual_reward_target"],
    projection_segments: ["monthly_amount","annual_amount","yoy_growth_pct","return_pct","start_year","end_year","current_balance"],
    projection_segment_yearly: ["segment_id","year","annual_amount","return_pct","growth_pct"],
    actual_overrides: ["amount"],
    goals: ["target_year","target_amount","current_allocation","monthly_contribution","expected_return_pct"],
    nw_snapshots: ["net_worth","total_assets","total_liabilities"],
    income_received: ["amount"],
    family: ["birth_year","earns_until"],
    policies: ["cover_lakh","deductible_lakh","premium","premium_growth_pct","renewal_month","start_year","end_year","after_work_premium"],
    family_goals: ["birth_year","start_age","years","first_year","every_years","last_year","last_age","cost_lakh","inflation_pct","resale_pct"]
  }[name] || [];
  rows.forEach(r => {
    numFields.forEach(f => {
      if (r[f] !== undefined && r[f] !== "" && r[f] !== null) {
        const n = Number(String(r[f]).replace(/,/g, ""));
        if (!isNaN(n)) r[f] = n;
      }
    });
  });
}

/* -------------------- Seed Load (initial) -------------------- */
const IS_FILE_PROTOCOL = window.location.protocol === "file:";

async function loadSeed() {
  if (window.VaultCloud && VaultCloud.mode() === "cloud" && !isAppDataEmpty() &&
      !confirm("Replace the data in your account with sample data? Your current data will be deleted from your account.")) return;
  let loaded = 0;
  let usedEmbedded = false;
  for (const [name, path] of Object.entries(SEED_FILES)) {
    let text = null;
    // Only try fetch when served via HTTP — skip on file:// to avoid CORS errors
    if (!IS_FILE_PROTOCOL) {
      try {
        const res = await fetch(path);
        if (res.ok) text = await res.text();
      } catch (e) { /* fall through to embedded */ }
    }
    // Fallback to embedded seed
    if (!text && window.EMBEDDED_SEED && window.EMBEDDED_SEED[name]) {
      text = window.EMBEDDED_SEED[name];
      usedEmbedded = true;
    }
    if (!text) continue;
    try {
      const rows = parseCSV(text);
      coerceNumeric(name, rows);
      appData[name] = rows;
      loaded++;
    } catch (e) {
      console.warn("Could not parse " + name + ":", e.message);
    }
  }
  if (loaded) {
    saveAll();
    toast("Loaded " + loaded + " seed file(s)" + (usedEmbedded ? " (from embedded data)" : ""));
    renderAll();
  } else {
    toast("Could not load seed data. Use Settings > Bulk Import to load CSVs manually.", "warn");
  }
}

/* -------------------- Tabs -------------------- */
function initTabs() {
  const goToTab = (tab) => {
    $$(".nav-item").forEach(b => b.classList.remove("active"));
    $$(".view").forEach(v => v.classList.remove("active"));
    const navItem = document.querySelector(`.nav-item[data-tab="${tab}"]`);
    if (navItem) navItem.classList.add("active");
    const sec = document.getElementById(tab);
    if (sec) sec.classList.add("active");
    updateTopbarTitle(tab);
    renderTab(tab);
    document.body.classList.remove("drawer-open");
  };
  $$(".nav-item[data-tab]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      goToTab(btn.dataset.tab);
    });
  });
  // Wire any [data-jump-tab] anchors (cross-references between tabs)
  document.body.addEventListener("click", (e) => {
    const a = e.target.closest("[data-jump-tab]");
    if (!a) return;
    e.preventDefault();
    goToTab(a.dataset.jumpTab);
  });
}

/* Mobile drawer (hamburger menu) */
function initDrawer() {
  const closeDrawer = () => document.body.classList.remove("drawer-open");
  const openDrawer  = () => document.body.classList.add("drawer-open");
  const toggleDrawer = () => document.body.classList.toggle("drawer-open");

  const hamburger = $("#hamburger-btn");
  if (hamburger) hamburger.onclick = toggleDrawer;

  const backdrop = $("#drawer-backdrop");
  if (backdrop) backdrop.onclick = closeDrawer;

  // Close on Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("drawer-open")) closeDrawer();
  });

  // Close when crossing back to desktop width
  const mql = window.matchMedia("(max-width: 880px)");
  if (mql.addEventListener) mql.addEventListener("change", e => { if (!e.matches) closeDrawer(); });
}
function renderTab(name) {
  switch (name) {
    case "dashboard": renderDashboard(); break;
    case "investments": renderInvestments(); break;
    case "loans": renderLoans(); break;
    case "real-estate": renderRealEstate(); break;
    case "expenses": renderExpenses(); break;
    case "planned": renderPlannedActual(); break;
    case "statements": /* static */ break;
    case "income": renderIncome(); break;
    case "planned-expenses": renderPlannedExpenses(); break;
    case "goals": if (window.VaultGoals) VaultGoals.render(); renderGoals(); break;
    case "family": if (window.VaultFamily) VaultFamily.render(); break;
    case "projections": renderProjections(); break;
    case "settings": updateStorageInfo(); renderInvestmentCategoriesEditor(); renderTaxonomyEditor(); break;
  }
}
function renderAll() {
  const active = $(".nav-item.active");
  if (active) renderTab(active.dataset.tab);
  updateStorageInfo();
}

/* -------------------- Chart helper -------------------- */
function themeColors() {
  const isLight = document.body.getAttribute("data-theme") === "light";
  return {
    text: isLight ? "rgba(15,20,35,0.74)" : "rgba(255,255,255,0.78)",
    textDim: isLight ? "rgba(15,20,35,0.42)" : "rgba(255,255,255,0.42)",
    grid: isLight ? "rgba(15,20,35,0.06)" : "rgba(255,255,255,0.06)",
    tooltipBg: isLight ? "rgba(255,255,255,0.96)" : "rgba(20,24,36,0.96)",
    tooltipBorder: isLight ? "rgba(15,20,35,0.12)" : "rgba(255,255,255,0.12)"
  };
}

function makeChart(canvasId, type, data, options = {}, plugins = []) {
  const ctx = $("#" + canvasId);
  if (!ctx) return;
  if (charts[canvasId]) { charts[canvasId].destroy(); }
  const tc = themeColors();

  // Apply gradient fill to line datasets if not already set
  if (type === "line" && data.datasets) {
    data.datasets.forEach((ds, i) => {
      if (ds.fill !== false && !ds._gradientApplied) {
        const c = ctx.getContext("2d");
        const grad = c.createLinearGradient(0, 0, 0, 300);
        const color = ds.borderColor || COLORS[i % COLORS.length];
        grad.addColorStop(0, color + "55");
        grad.addColorStop(1, color + "00");
        if (ds.fill) ds.backgroundColor = grad;
        ds.tension = ds.tension ?? 0.35;
        ds.borderWidth = ds.borderWidth ?? 2;
        ds.pointRadius = ds.pointRadius ?? 0;
        ds.pointHoverRadius = 4;
        ds._gradientApplied = true;
      }
    });
  }

  // For bar charts: rounded corners
  if (type === "bar" && data.datasets) {
    data.datasets.forEach(ds => {
      ds.borderRadius = ds.borderRadius ?? 6;
      ds.borderSkipped = false;
    });
  }

  // For doughnut: thicker cutout for modern look
  const isDonut = type === "doughnut" || type === "pie";

  // For doughnut/pie: precompute total to show percentages in legend + tooltip
  const donutTotal = isDonut && data.datasets && data.datasets[0]
    ? data.datasets[0].data.reduce((s, v) => s + (Number(v) || 0), 0)
    : 0;

  const defaultOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 600, easing: "easeOutQuart" },
    cutout: isDonut ? "65%" : undefined,
    plugins: {
      legend: {
        position: isDonut ? "right" : "top",
        labels: {
          color: tc.text,
          font: { size: 11, family: "Inter", weight: "500" },
          boxWidth: 10,
          boxHeight: 10,
          padding: 12,
          usePointStyle: true,
          pointStyle: "circle",
          // For doughnut: show category · percentage in legend
          generateLabels: isDonut ? (chart) => {
            const d = chart.data;
            const ds = d.datasets[0];
            const bg = ds.backgroundColor;
            return d.labels.map((label, i) => {
              const val = Number(ds.data[i]) || 0;
              const pct = donutTotal > 0 ? (val / donutTotal * 100).toFixed(1) : "0.0";
              return {
                text: `${label} · ${pct}%`,
                fillStyle: Array.isArray(bg) ? bg[i % bg.length] : bg,
                strokeStyle: Array.isArray(bg) ? bg[i % bg.length] : bg,
                pointStyle: "circle",
                hidden: false,
                index: i
              };
            });
          } : undefined
        }
      },
      tooltip: {
        backgroundColor: tc.tooltipBg,
        borderColor: tc.tooltipBorder,
        borderWidth: 1,
        titleColor: tc.text,
        bodyColor: tc.text,
        padding: 12,
        cornerRadius: 8,
        titleFont: { size: 12, weight: "600", family: "Inter" },
        bodyFont: { size: 12, family: "Inter" },
        boxPadding: 6,
        callbacks: {
          label: (ctx) => {
            const lbl = ctx.dataset.label || ctx.label || "";
            const val = ctx.parsed.y !== undefined ? ctx.parsed.y : ctx.parsed;
            if (isDonut && donutTotal > 0) {
              const pct = (Number(val) / donutTotal * 100).toFixed(1);
              return ` ${ctx.label}: ${fmtINR(val)} (${pct}%)`;
            }
            return ` ${lbl}: ${fmtINR(val)}`;
          }
        }
      }
    },
    scales: isDonut ? {} : {
      x: {
        ticks: { color: tc.textDim, font: { size: 10, family: "Inter" }, maxRotation: 0 },
        grid: { color: tc.grid, drawBorder: false }
      },
      y: {
        ticks: { color: tc.textDim, font: { size: 10, family: "Inter" }, callback: (v) => fmtINR(v) },
        grid: { color: tc.grid, drawBorder: false }
      }
    }
  };
  // Deep-ish merge
  const merged = JSON.parse(JSON.stringify(defaultOptions));
  Object.keys(options).forEach(k => {
    if (typeof options[k] === "object" && !Array.isArray(options[k])) {
      merged[k] = Object.assign({}, merged[k] || {}, options[k]);
    } else merged[k] = options[k];
  });
  charts[canvasId] = new Chart(ctx, { type, data, options: merged, plugins });
}

/* -------------------- Calculations -------------------- */
function totalInvestments() {
  return appData.investments.reduce((acc, r) => {
    acc.invested += investedRupees(r);
    acc.current += Number(r.current_value_lakh || 0) * 100000;
    acc.realized += Number(r.realized_profit_lakh || 0) * 100000;
    if (hasValue(r.annual_contribution_lakh)) acc.contrib += Number(r.annual_contribution_lakh) * 100000;
    return acc;
  }, { invested: 0, current: 0, realized: 0, contrib: 0 });
}
function totalLoans() {
  const active = appData.loans.filter(l => Number(l.outstanding || 0) > 0);
  return {
    outstanding: appData.loans.reduce((s, l) => s + Number(l.outstanding || 0), 0),
    emi: appData.loans.reduce((s, l) => s + Number(l.emi || 0), 0),
    activeCount: active.length
  };
}
function totalRealEstate() {
  return appData.real_estate.reduce((acc, r) => {
    acc.value += Number(r.current_value || 0);
    acc.loan += Number(r.outstanding_loan || 0);
    acc.rent += Number(r.monthly_rent || 0);
    return acc;
  }, { value: 0, loan: 0, rent: 0 });
}
function totalAssets() {
  const inv = totalInvestments();
  const re = totalRealEstate();
  return inv.current + re.value;
}
function totalLiabilities() {
  return totalLoans().outstanding;
}
function netWorth() {
  return totalAssets() - totalLiabilities();
}
function plannedMonthly() {
  return appData.planned_budget.reduce((s, r) => s + Number(r.monthly || 0), 0);
}

/* -------------------- Dashboard -------------------- */
// Ensure Future/Dashboard segments reflect the latest holdings before any KPI or chart is computed.
// Called at the top of every render so users don't have to click "Sync" manually.
function autoSyncSegmentBalances() {
  try { syncInvestmentBalancesFromHoldings(false); } catch (e) { console.warn("autoSync failed:", e); }
  try { if (window.VaultFamily) VaultFamily.syncPolicySegments(); } catch (e) { console.warn("Policy rows", e); }
  try { if (window.VaultGoals) VaultGoals.syncGoalSegments(); } catch (e) { console.warn("Goal rows", e); }
}

function isAppDataEmpty() {
  const arrays = ["investments", "loans", "real_estate", "transactions", "planned_budget", "projection_segments", "goals", "income_received"];
  return arrays.every(k => !appData[k] || appData[k].length === 0);
}

function renderDashboard() {
  // Auto-refresh investment segment balances from Investments + Real Estate tabs first
  autoSyncSegmentBalances();

  // Show welcome card if nothing has been added yet (fresh visitor)
  const welcome = $("#welcome-card");
  if (welcome) welcome.style.display = isAppDataEmpty() ? "block" : "none";

  // ---- Compute investor metrics from Future tab segments ----
  const segments = appData.projection_segments || [];
  const investmentSegs = segments.filter(s => s.type === "investment");
  const incomeSegs = segments.filter(s => s.type === "income");
  const expenseSegs = segments.filter(s => s.type === "expense");

  const loans = totalLoans();
  const totalAssets = investmentSegs.reduce((sum, s) => sum + Number(s.current_balance || 0), 0);
  const totalLiabilities = loans.outstanding;
  const netWorth = totalAssets - totalLiabilities;

  // Liquid net worth: exclude Real Estate + Retirement
  const liquidAssets = investmentSegs
    .filter(s => customCategoryOf(s) ? segRole(s) === "liquid" : !/real\s*estate|retirement|pf\b|nps/i.test(s.name || ""))
    .reduce((sum, s) => sum + Number(s.current_balance || 0), 0);
  const liquidNW = liquidAssets - totalLiabilities;

  const debtRatio = totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : 0;
  const debtVerdict = debtRatio < 20 ? "Healthy" : debtRatio < 40 ? "Moderate" : "High";

  const annualExpense = expenseSegs.reduce((sum, s) => sum + effectiveAnnual(s), 0);
  const monthlyExpense = annualExpense / 12;
  const runwayMonths = monthlyExpense > 0 ? totalAssets / monthlyExpense : Infinity;
  const runwayStr = isFinite(runwayMonths) ? Math.round(runwayMonths) + " mo" : "∞";

  const annualIncome = incomeSegs.reduce((sum, s) => sum + effectiveAnnual(s), 0);
  const annualInvestContrib = investmentSegs.reduce((sum, s) => sum + effectiveAnnual(s), 0);
  const savingsRate = annualIncome > 0 ? (annualInvestContrib / annualIncome) * 100 : 0;

  // Financial independence: worked out from the Future tab, year by year (see fiAnalysis)
  let fi = null;
  try { fi = fiAnalysis(); } catch (e) { console.warn("FI compute failed:", e); }

  // ---- Render ----
  $("#kpi-networth").textContent = fmtINR(netWorth);
  $("#kpi-liquid-nw").textContent = fmtINR(liquidNW);
  $("#kpi-debt-ratio").textContent = fmtPct(debtRatio);
  $("#kpi-debt-ratio-meta").textContent = `${debtVerdict} · ${fmtINR(totalLiabilities)} debt`;
  $("#kpi-runway").textContent = runwayStr;

  $("#kpi-assets").textContent = fmtINR(totalAssets);
  $("#kpi-liabilities").textContent = "-" + fmtINR(totalLiabilities).replace("-","");
  $("#kpi-savings").textContent = fmtINR(annualInvestContrib);
  $("#kpi-savings-meta").textContent = annualIncome > 0 ? `of ${fmtINR(annualIncome)} income` : "no income set";
  $("#kpi-savings-rate").textContent = fmtPct(savingsRate);
  $("#kpi-monthly-planned").textContent = fmtINR(plannedMonthly());

  // This month spend
  const now = new Date();
  const thisMonthKey = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
  const monthTxns = appData.transactions.filter(t => monthKey(t.date) === thisMonthKey);
  const monthSpend = monthTxns.reduce((s, t) => s + Math.max(0, Number(t.amount || 0)), 0);
  $("#kpi-month-spend").textContent = fmtINR(monthSpend);

  const variance = monthSpend - plannedMonthly();
  const vEl = $("#kpi-variance");
  vEl.textContent = (variance >= 0 ? "+" : "") + fmtINR(variance);
  vEl.className = "kpi-value " + (variance > 0 ? "text-danger" : "text-success");

  renderDashboardFI(fi);
  renderFIRoad(fi);
  // Gold, silver and mutual funds at today's price (one row on the Dashboard)
  if (typeof renderGoldCard === "function") renderGoldCard();
  if (typeof renderSilverCard === "function") renderSilverCard();
  if (typeof renderFundsCard === "function") renderFundsCard();

  // "As of" date string
  const asOf = $("#dash-as-of");
  if (asOf) asOf.textContent = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

  // Liquidity Ladder
  renderLiquidityLadder(investmentSegs, monthlyExpense);

  // Historical Net Worth chart
  renderNetWorthHistory();

  // Asset Allocation pie — sourced from Future tab investment segments (current_balance)
  const nonZero = investmentSegs.filter(s => Number(s.current_balance || 0) > 0);
  makeChart("chart-allocation", "doughnut", {
    labels: nonZero.map(s => s.name),
    datasets: [{
      data: nonZero.map(s => Number(s.current_balance || 0)),
      backgroundColor: COLORS,
      borderColor: "#1a2028",
      borderWidth: 2
    }]
  });

  // Net Worth Composition bar — each segment + loans (negative bar)
  const compLabels = [...investmentSegs.map(s => s.name), "Loans"];
  const compValues = [...investmentSegs.map(s => Number(s.current_balance || 0)), -loans.outstanding];
  const compColors = [...investmentSegs.map((_, i) => COLORS[i % COLORS.length]), COLORS[3]];
  makeChart("chart-networth", "bar", {
    labels: compLabels,
    datasets: [{ label: "₹", data: compValues, backgroundColor: compColors }]
  });

  // Spend by category last 30 days
  const since = new Date(); since.setDate(since.getDate() - 30);
  const recent = appData.transactions.filter(t => new Date(t.date) >= since && Number(t.amount) > 0);
  const byCat = {};
  recent.forEach(t => {
    byCat[t.category || "Uncategorized"] = (byCat[t.category || "Uncategorized"] || 0) + Number(t.amount);
  });
  const sortedCats = Object.entries(byCat).sort((a,b) => b[1]-a[1]);
  makeChart("chart-spend-cat", "doughnut", {
    labels: sortedCats.map(e => e[0]),
    datasets: [{ data: sortedCats.map(e => e[1]), backgroundColor: COLORS, borderColor: "#1a2028", borderWidth: 2 }]
  });

  // Monthly trend (last 12 months)
  const monthly = {};
  appData.transactions.forEach(t => {
    const k = monthKey(t.date);
    if (!k) return;
    monthly[k] = (monthly[k] || 0) + Math.max(0, Number(t.amount || 0));
  });
  const sortedMonths = Object.keys(monthly).sort().slice(-12);
  makeChart("chart-monthly-trend", "line", {
    labels: sortedMonths.map(monthLabel),
    datasets: [{
      label: "Spend",
      data: sortedMonths.map(k => monthly[k]),
      borderColor: COLORS[0],
      backgroundColor: "rgba(79,158,255,0.15)",
      fill: true, tension: 0.3
    }]
  });
}

/* -------------------- Investments tab -------------------- */
function renderInvestments() {
  if (typeof applyGoldRate === "function") { try { applyGoldRate(); } catch (e) { console.warn("gold:", e); } }
  const inv = totalInvestments();
  $("#inv-total-invested").textContent = fmtINR(inv.invested);
  $("#inv-total-current").textContent = fmtINR(inv.current);
  $("#inv-unrealised").textContent = fmtINR(inv.current - inv.invested);
  $("#inv-realised").textContent = fmtINR(inv.realized);
  const invContribEl = $("#inv-annual-contrib");
  if (invContribEl) invContribEl.innerHTML = `${fmtINR(inv.contrib)}${inv.contrib > 0 ? `<span class="summary-sub">${fmtINR(inv.contrib / 12)} a month</span>` : ""}`;

  // Category breakdown bar
  const cats = {};
  appData.investments.forEach(r => {
    const c = r.category || "Other";
    if (!cats[c]) cats[c] = { invested: 0, current: 0 };
    cats[c].invested += investedRupees(r);
    cats[c].current += Number(r.current_value_lakh || 0) * 100000;
  });
  const labels = Object.keys(cats);
  makeChart("chart-inv-category", "bar", {
    labels,
    datasets: [
      { label: "Invested", data: labels.map(l => cats[l].invested), backgroundColor: COLORS[7] },
      { label: "Current", data: labels.map(l => cats[l].current), backgroundColor: COLORS[1] }
    ]
  });

  const defEl = $("#inv-return-defaults");
  if (defEl) {
    const used = investmentCategories().filter(c => !c.noContrib && (appData.investments || []).some(h => holdingCategoryKey(h.category) === (c.builtin ? c.key : c.name)));
    defEl.innerHTML = `Amounts in ₹ lakh. <b>Monthly × 12 = Annual</b>: what you add to a holding this year; your plan uses it (blank = nothing set).` + (used.length ? ` A grey Return % is the category's default: ${used.map(c => `${escapeHtml(c.name)} ${Number(c.return_pct)}%`).join(" · ")}. <a href="#" data-goto-settings>Change in Settings</a>` : "");
    const a = defEl.querySelector("[data-goto-settings]");
    if (a) a.addEventListener("click", (e) => { e.preventDefault(); const n = document.querySelector('.nav-item[data-tab="settings"]'); if (n) n.click(); setTimeout(() => { const c = $("#inv-cat-editor"); if (c) c.scrollIntoView({ block: "start" }); }, 50); });
  }
  syncInvestmentBalancesFromHoldings(false);
  renderInvestmentGroups();               // holdings, one group per category
  renderGainsToBook();                    // tax-free equity gains to book before 31 March, per person
  renderCategoryPlan($("#inv-plan"), (appData.projection_segments || []).filter(s => s.type === "investment" && !["property", "annuity"].includes(segRole(s))), renderInvestments);
}

/* Tax-free equity gains to book before 31 March: for each person (or just you), which equity holdings to sell and buy
   back so up to ₹1.25 lakh of gains is booked tax-free this year. Uses each holding's Invested and Current value. */
function equityGainsPlan() {
  const TX = taxSettings(), M = taxOwnerModel(TX.on && TX.byOwner);
  const isEq = (h) => { const k = holdingCategoryKey(h.category); if (k === "Equity") return true; const cc = customCategoryForHolding(h.category); return !!(cc && cc.tax === "equity"); };
  const people = {};
  (appData.investments || []).forEach(h => {
    const v = Number(h.current_value_lakh || 0) * 100000, c = hasValue(h.invested_lakh) ? Number(h.invested_lakh) * 100000 : 0;
    if (!isEq(h) || !(v > 0) || !(c > 0) || v <= c) return;
    if (window.VaultMarkets && VaultMarkets.metalOf && VaultMarkets.metalOf(h)) return;   // a gold or silver ETF/fund filed under Equity isn't equity for tax
    const k = M.keyOf(h.owner);
    (people[k] = people[k] || []).push({ h, value: v, gain: v - c, frac: (v - c) / v });
  });
  return Object.keys(people).map(k => {
    let left = TAX_RULES.equityExempt;
    const picks = [];
    people[k].sort((a, b) => b.frac - a.frac).forEach(x => {
      if (left <= 1) return;
      const sell = Math.min(x.value, left / x.frac), g = sell * x.frac;
      picks.push({ h: x.h, sell, gain: g }); left -= g;
    });
    return { key: k, label: M.label(k), picks, booked: TAX_RULES.equityExempt - left, unrealised: people[k].reduce((t, x) => t + x.gain, 0) };
  }).sort((a, b) => (a.key === "self" ? -1 : b.key === "self" ? 1 : a.label.localeCompare(b.label)));
}
function renderGainsToBook() {
  const card = $("#gains-card");
  if (!card) return;
  const TX = taxSettings();
  const plan = TX.on ? equityGainsPlan() : [];
  if (!plan.length) { card.hidden = true; card.innerHTML = ""; return; }
  const now = new Date(), fyEnd = now.getMonth() >= 3 ? now.getFullYear() + 1 : now.getFullYear();
  card.hidden = false;
  card.innerHTML = `
    <div class="card-head"><h3>Tax-free gains to book before 31 March ${fyEnd}</h3><span class="muted small">${TX.byOwner ? "per person" : "everything as yours"} · up to ₹1.25 lakh of equity gains each, tax-free</span></div>
    <div class="gains-people">${plan.map(p => `
      <div class="gains-person">
        <div class="gains-head"><b>${escapeHtml(p.label)}</b><span class="muted small">books ${fmtINR(p.booked)} of ${fmtINR(p.unrealised)} gains on paper</span></div>
        <ul>${p.picks.map(x => `<li>Sell <b>${fmtINR(x.sell)}</b> of ${escapeHtml(x.h.entity || "")} and buy it back <span class="muted small">(books ${fmtINR(x.gain)})</span></li>`).join("")}</ul>
      </div>`).join("")}</div>
    <p class="muted small">Selling and buying back the same day books the gain tax-free and raises your cost, so you pay less tax when you sell for real. Only units held more than a year count as long-term (Vault doesn't know when you bought), and this doesn't know about gains you've already booked this year. ${TX.byOwner ? "" : "Turn on “Tax each person separately” in FI details (Future tab) to see each owner's own ₹1.25 lakh. "}General information; check with your CA.</p>`;
}
/* Holdings grouped by category: search and open/close each category (kept for this visit only) */
let invSearch = "";
const invCollapsed = new Set();      // categories you closed
const invSearchClosed = new Set();   // categories you closed while searching (forgotten when the search changes)
function renderInvestmentGroups() {
  const root = $("#inv-groups");
  if (!root) return;
  const y = new Date().getFullYear(), ny = y + 1;
  const holdings = appData.investments || [];
  if (!holdings.length) {
    root.innerHTML = `<div class="muted" style="padding:30px;text-align:center"><p>No holdings yet.</p>
      <p class="small">Click <b>+ Add</b> or <b>Import</b> above. Each holding goes into its category here, with what you add to it every year.</p></div>`;
    applyInvFilter();
    return;
  }
  const cats = investmentCategories().filter(c => !c.noContrib);
  const keyOf = c => c.builtin ? c.key : c.name;
  const order = cats.filter(c => keyOf(c) !== "Other").map(keyOf).concat(["Other"]);
  const nameOf = k => { const c = cats.find(x => keyOf(x) === k); return c ? c.name : k; };
  const defReturn = k => { const c = cats.find(x => keyOf(x) === k); return c && hasValue(c.return_pct) ? Number(c.return_pct) : null; };
  // The plan's row for each category (this year's and next year's amount, step-up, end year)
  const segFor = {};
  (appData.projection_segments || []).filter(s => s.type === "investment").forEach(s => {
    const c = categoryForSegment(s);
    if (c && !c.noContrib && !segFor[keyOf(c)]) segFor[keyOf(c)] = s;
  });
  const byKey = {};
  holdings.forEach(h => { const k = holdingCategoryKey(h.category); (byKey[k] = byKey[k] || []).push(h); });
  const cur = h => Number(h.current_value_lakh || 0) * 100000;
  const add = h => hasValue(h.annual_contribution_lakh) ? Number(h.annual_contribution_lakh) * 100000 : 0;
  const grand = holdings.reduce((t, h) => t + cur(h), 0);
  const stepOf = (seg) => { const r = typeof carryRuleFor === "function" ? carryRuleFor(seg.id, ny) : null; return r && hasValue(r.growth_pct) ? Number(r.growth_pct) : Number(seg.yoy_growth_pct || 0); };
  const L = (v, d = 2) => toLakh(v, d);
  const keys = order.filter(k => byKey[k]).concat(Object.keys(byKey).filter(k => !order.includes(k)));
  root.innerHTML = keys.map(k => {
    const rows = byKey[k].slice().sort((a, b) => cur(b) - cur(a));
    const name = nameOf(k), seg = segFor[k];
    const value = rows.reduce((t, h) => t + cur(h), 0), invested = rows.reduce((t, h) => t + investedRupees(h), 0);
    const gain = value - invested, gainPct = invested > 0 ? gain / invested * 100 : null;
    const fromHoldings = rows.reduce((t, h) => t + add(h), 0);
    const now = seg ? contribAtYear(seg, y) : fromHoldings, next = seg ? contribAtYear(seg, ny) : fromHoldings;
    const other = now - fromHoldings, idle = rows.filter(h => add(h) <= 0).length;
    const plan = [];
    if (now > 0) plan.push(`Adding ${fmtINR(now / 12)} a month (${fmtINR(now)} a year)`);
    else plan.push(next > 0 ? "Nothing added this year" : "Not adding anything new");
    if (seg && next > 0 && Math.abs(next - now * (1 + Number(seg.yoy_growth_pct || 0) / 100)) > 100 && next !== now) plan.push(`from ${ny}: ${fmtINR(next / 12)} a month`);
    if (seg && (now > 0 || next > 0)) { const st = stepOf(seg); if (st) plan.push(`step-up ${+st.toFixed(2)}% a year`); }
    if (seg && Number(seg.end_year) && (now > 0 || next > 0)) plan.push(`until ${Number(seg.end_year)}`);
    const dr = defReturn(k);
    const body = rows.map(h => {
      const v = cur(h), inv = investedRupees(h), g = v - inv, gp = inv > 0 ? g / inv * 100 : null, a = add(h);
      const rule = holdingRule(h), my = holdingMaturesYear(h);
      const goalName = (rule ? rule.goals : []).map(id => (appData.family_goals || []).find(g => String(g.id) === id)).filter(Boolean)
        .map(g => String(g.name || "").trim() || (window.VaultGoals ? VaultGoals.nameOf(g) : "a goal")).join(", then ");
      const sub = [h.term, my ? `matures ${my}` : h.expiry ? `till ${h.expiry}` : "", rule && rule.lock === "maturity" ? "locked" : rule && rule.lock === "ssy" ? "half at 18" : "",
        rule && rule.taxFree ? "tax-free" : "", rule && rule.contribUntil ? `new money until ${rule.contribUntil}` : "", goalName ? `for ${goalName}` : "",
        Number(h.realized_profit_lakh) ? `realised ₹${Number(h.realized_profit_lakh)}L` : ""].filter(Boolean).join(" · ");
      const search = [h.entity, h.owner, name, h.category, h.term, h.notes, h.expiry, goalName].filter(Boolean).join(" ").toLowerCase();
      const ret = hasValue(h.return_pct) ? `${+Number(h.return_pct)}` : (dr !== null ? `<span class="muted" title="${escapeHtml(name)} default (Settings)">${dr}</span>` : "");
      return `
        <tr data-inv-id="${escapeHtml(String(h.id))}" data-search="${escapeHtml(search)}" data-value="${Math.round(v)}" data-add="${Math.round(a)}">
          <td class="inv-name"><span class="inv-entity" title="${escapeHtml(h.entity || "")}">${escapeHtml(h.entity || "(no name)")}</span>${sub ? `<span class="inv-sub">${escapeHtml(sub)}</span>` : ""}</td>
          <td>${escapeHtml(h.owner || "")}</td>
          <td class="num">${L(inv)}</td>
          <td class="num"><b>${L(v)}</b></td>
          <td class="num">${Math.abs(g) >= 500 ? `<span class="${g >= 0 ? "text-success" : "text-danger"}">${g >= 0 ? "+" : "−"}${L(Math.abs(g))}</span>${gp !== null ? `<span class="inv-sub">${g >= 0 ? "+" : "−"}${Math.abs(gp).toFixed(1)}%</span>` : ""}` : `<span class="muted">—</span>`}</td>
          <td class="num">${ret}</td>
          <td class="inv-amt"><input type="number" step="0.001" min="0" class="num" data-inv-amt="monthly" value="${hasValue(h.annual_contribution_lakh) ? L(a / 12, 3) : ""}" placeholder="—" aria-label="Monthly amount for ${escapeHtml(h.entity || "")}"></td>
          <td class="inv-amt"><input type="number" step="0.01" min="0" class="num" data-inv-amt="annual" value="${hasValue(h.annual_contribution_lakh) ? +Number(h.annual_contribution_lakh).toFixed(4) : ""}" placeholder="—" aria-label="Annual amount for ${escapeHtml(h.entity || "")}"></td>
          <td class="muted small inv-notes" title="${escapeHtml(h.notes || "")}">${escapeHtml(h.notes || "")}</td>
          <td class="actions"><button class="btn-mini" data-action="edit" data-entity="investments" data-id="${escapeHtml(String(h.id))}" title="Edit">✎</button><button class="btn-mini danger" data-action="delete" data-entity="investments" data-id="${escapeHtml(String(h.id))}" title="Delete">🗑</button></td>
        </tr>`;
    }).join("");
    return `
      <div class="exp-group inv-group" data-cat="${escapeHtml(k)}">
        <div class="inv-group-head">
          <button type="button" class="inv-toggle" aria-expanded="true"><span class="inv-chev" aria-hidden="true">▾</span><h4>${escapeHtml(name)} <span class="exp-group-count">${rows.length}</span><span class="inv-match"></span></h4></button>
          <div class="inv-figs">
            <div><b>${fmtINR(value)}</b> <span class="muted">· invested ${fmtINR(invested)}</span>${gainPct !== null && Math.abs(gain) >= 500 ? ` · <span class="${gain >= 0 ? "text-success" : "text-danger"}">${gain >= 0 ? "+" : "−"}${Math.abs(gainPct).toFixed(1)}%</span>` : ""}${grand > 0 ? ` <span class="muted">· ${Math.round(value / grand * 100)}% of total</span>` : ""}</div>
            <div class="muted">${plan.map(escapeHtml).join(" · ")}</div>
          </div>
          <button class="btn btn-sm" data-inv-add="${escapeHtml(k)}">+ Add to ${escapeHtml(name)}</button>
        </div>
        <div class="inv-group-body table-scroll">
          <table class="data-table inv-table"><colgroup><col class="c-name"><col class="c-acct"><col class="c-num"><col class="c-num"><col class="c-gain"><col class="c-ret"><col class="c-amt"><col class="c-amt"><col class="c-notes"><col class="c-act"></colgroup>
            <thead><tr><th>Holding</th><th>Account</th><th class="num">Invested ₹L</th><th class="num">Current ₹L</th><th class="num">Gain ₹L</th><th class="num">Return %</th><th class="num">Monthly ₹L</th><th class="num">Annual ₹L</th><th>Notes</th><th></th></tr></thead>
            <tbody>${body}
              ${other > 1 ? `<tr class="inv-other"><td class="muted" colspan="6">Set on your plan, not on a holding <span class="small">(change it in Contributions &amp; returns by year, below)</span></td><td class="num muted">${L(other / 12, 3)}</td><td class="num muted">${L(other)}</td><td colspan="2"></td></tr>` : ""}
              <tr class="inv-total"><td colspan="2"><b>Total</b>${idle > 0 && now > 0 ? ` <span class="muted small">· ${idle} ${idle === 1 ? "holding gets" : "holdings get"} nothing new</span>` : ""}</td><td class="num"><b>${L(invested)}</b></td><td class="num"><b>${L(value)}</b></td><td class="num"><b class="${gain >= 0 ? "text-success" : "text-danger"}">${gain >= 0 ? "+" : "−"}${L(Math.abs(gain))}</b></td><td></td><td class="num"><b>${L(now / 12, 3)}</b></td><td class="num"><b>${L(now)}</b></td><td colspan="2"></td></tr>
            </tbody>
          </table>
        </div>
      </div>`;
  }).join("");
  const reAdd = (appData.real_estate || []).reduce((t, r) => t + Number(r.annual_contribution || 0), 0);
  if (reAdd > 0) root.insertAdjacentHTML("beforeend", `<p class="muted small inv-foot">Real estate adds ${fmtINR(reAdd)} a year more: see the Real Estate tab.</p>`);
  // Open / close a category
  root.querySelectorAll(".inv-toggle").forEach(b => b.addEventListener("click", () => {
    const k = b.closest(".inv-group").dataset.cat, set = invSearch.trim() ? invSearchClosed : invCollapsed;
    set.has(k) ? set.delete(k) : set.add(k);
    applyInvFilter();
  }));
  root.querySelectorAll("[data-inv-add]").forEach(b => b.addEventListener("click", () => {
    const k = b.dataset.invAdd;
    invCollapsed.delete(k);
    openEditModal("investments", null, { category: k === "Other" ? "" : k, term: "Long Term" });
  }));
  root.querySelectorAll("button[data-action]").forEach(b => b.addEventListener("click", () => {
    if (b.dataset.action === "edit") openEditModal("investments", b.dataset.id);
    else if (b.dataset.action === "delete") deleteRow("investments", b.dataset.id);
  }));
  // Monthly × 12 = the holding's Annual contribution (blank = not set)
  root.querySelectorAll("input[data-inv-amt]").forEach(inp => inp.addEventListener("change", () => {
    const h = holdings.find(x => String(x.id) === inp.closest("tr").dataset.invId);
    if (!h) return;
    if (String(inp.value).trim() === "") h.annual_contribution_lakh = "";
    else {
      const v = Math.max(0, Number(inp.value) || 0);
      h.annual_contribution_lakh = +(inp.dataset.invAmt === "monthly" ? v * 12 : v).toFixed(4);
    }
    syncInvestmentBalancesFromHoldings();
    saveAll();
    renderInvestments();
  }));
  applyInvFilter();
}
// Show the holdings that match the search, and open or close each category
function applyInvFilter() {
  const root = $("#inv-groups"), info = $("#inv-search-info");
  if (!root) return;
  const words = invSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  let total = 0, shown = 0, value = 0, adding = 0, groups = 0;
  root.querySelectorAll(".inv-group").forEach(g => {
    const k = g.dataset.cat;
    const trs = [...g.querySelectorAll("tr[data-inv-id]")];
    let n = 0;
    trs.forEach(tr => {
      const hit = !searching || words.every(w => tr.dataset.search.includes(w));
      tr.hidden = !hit;
      if (hit) { n++; value += Number(tr.dataset.value) || 0; adding += Number(tr.dataset.add) || 0; }
    });
    total += trs.length; shown += n; if (n) groups++;
    g.querySelectorAll("tr.inv-other, tr.inv-total").forEach(tr => { tr.hidden = searching; });
    g.hidden = searching && n === 0;
    const open = searching ? !invSearchClosed.has(k) : !invCollapsed.has(k);
    g.classList.toggle("collapsed", !open);
    const t = g.querySelector(".inv-toggle");
    if (t) { t.setAttribute("aria-expanded", String(open)); t.title = open ? "Hide holdings" : "Show holdings"; }
    const m = g.querySelector(".inv-match");
    if (m) m.textContent = searching && n < trs.length ? `${n} match${n === 1 ? "" : "es"}` : "";
  });
  if (info) {
    const q = invSearch.trim();
    info.innerHTML = !total ? "" : !searching ? `${total} holding${total === 1 ? "" : "s"} in ${groups} categor${groups === 1 ? "y" : "ies"}`
      : shown ? `<b>${shown}</b> of ${total} holdings match “${escapeHtml(q)}” · worth ${fmtINR(value)}${adding > 0 ? ` · adding ${fmtINR(adding / 12)} a month` : ""}`
      : `No holding matches “${escapeHtml(q)}”. Try a fund name, an account (Self, HUF), a category or a word from the notes.`;
  }
}
function wireInvestmentSearch() {
  const box = $("#inv-search");
  if (box) {
    box.value = invSearch;
    box.addEventListener("input", () => { invSearch = box.value; invSearchClosed.clear(); applyInvFilter(); });
    box.addEventListener("keydown", (e) => { if (e.key === "Escape" && box.value) { e.preventDefault(); box.value = ""; invSearch = ""; invSearchClosed.clear(); applyInvFilter(); } });
  }
  const keys = () => [...document.querySelectorAll("#inv-groups .inv-group")].map(g => g.dataset.cat);
  $("#inv-expand-all")?.addEventListener("click", () => { invCollapsed.clear(); invSearchClosed.clear(); applyInvFilter(); });
  $("#inv-collapse-all")?.addEventListener("click", () => { keys().forEach(k => { invCollapsed.add(k); invSearchClosed.add(k); }); applyInvFilter(); });
}

/* -------------------- Loans tab -------------------- */
function renderLoans() {
  const l = totalLoans();
  $("#loan-total-out").textContent = fmtINR(l.outstanding);
  $("#loan-total-emi").textContent = fmtINR(l.emi);
  $("#loan-active-count").textContent = l.activeCount;
  renderTable("tbl-loans", appData.loans, [
    { key: "category", label: "Category" },
    { key: "outstanding", label: "Outstanding", num: true, fmt: fmtINR },
    { key: "end_year", label: "End Year" },
    { key: "emi", label: "EMI", num: true, fmt: fmtINR },
    { key: "notes", label: "Notes" }
  ], "loans");
}

/* -------------------- Real Estate tab -------------------- */
function renderRealEstate() {
  const re = totalRealEstate();
  $("#re-count").textContent = appData.real_estate.length;
  $("#re-value").textContent = fmtINR(re.value);
  $("#re-loan").textContent = fmtINR(re.loan);
  $("#re-rent").textContent = fmtINR(re.rent);
  const reContribEl = $("#re-annual-contrib");
  if (reContribEl) reContribEl.textContent = fmtINR(appData.real_estate.reduce((sum, p) =>
    sum + (hasValue(p.annual_contribution) ? Number(p.annual_contribution) : 0), 0));
  renderTable("tbl-real-estate", appData.real_estate, [
    { key: "property", label: "Property" },
    { key: "address", label: "Address" },
    { key: "owner", label: "Owner" },
    { key: "purchase_year", label: "Year" },
    { key: "acquired_cost", label: "Acquired", num: true, fmt: fmtINR },
    { key: "current_value", label: "Current Value", num: true, fmt: fmtINR },
    { key: "outstanding_loan", label: "Loan", num: true, fmt: fmtINR },
    { key: "monthly_rent", label: "Rent", num: true, fmt: fmtINR },
    { key: "annual_contribution", label: "Annual Contrib", num: true, fmt: v => hasValue(v) ? fmtINR(v) : "" },
    { key: "notes", label: "Notes" }
  ], "real_estate");
  syncInvestmentBalancesFromHoldings(false);
  renderCategoryPlan($("#re-plan"), (appData.projection_segments || []).filter(s => s.type === "investment" && segRole(s) === "property"), renderRealEstate);
}

/* -------------------- Expenses tab -------------------- */
function renderExpenses() {
  const mode = $("#exp-view-mode").value;
  populateExpensePeriod(mode);
  const period = $("#exp-period").value;

  let txns = appData.transactions.slice();
  if (mode === "month" && period) txns = txns.filter(t => monthKey(t.date) === period);
  else if (mode === "year" && period) txns = txns.filter(t => yearKey(t.date) === period);
  else if (mode === "category" && period) txns = txns.filter(t => (t.category || "") === period);

  // Summary
  const debits = txns.filter(t => Number(t.amount) > 0);
  const credits = txns.filter(t => Number(t.amount) < 0);
  const debitTotal = debits.reduce((s, t) => s + Number(t.amount), 0);
  const creditTotal = credits.reduce((s, t) => s + Number(t.amount), 0);
  $("#exp-summary").innerHTML = `
    <div class="summary"><span class="label">Transactions</span><span class="value">${txns.length}</span></div>
    <div class="summary"><span class="label">Total Spend</span><span class="value">${fmtINR(debitTotal)}</span></div>
    <div class="summary"><span class="label">Credits/Refunds</span><span class="value positive">${fmtINR(creditTotal)}</span></div>
    <div class="summary"><span class="label">Net</span><span class="value">${fmtINR(debitTotal + creditTotal)}</span></div>
  `;

  // Category pie
  const byCat = {};
  txns.forEach(t => {
    const c = t.category || "Uncategorized";
    byCat[c] = (byCat[c] || 0) + Math.max(0, Number(t.amount));
  });
  const sortedCat = Object.entries(byCat).sort((a,b) => b[1]-a[1]);
  makeChart("chart-exp-pie", "doughnut", {
    labels: sortedCat.map(e => e[0]),
    datasets: [{ data: sortedCat.map(e => e[1]), backgroundColor: COLORS, borderColor: "#1a2028", borderWidth: 2 }]
  });

  // Period trend (all-time view, regardless of filter)
  const trendBuckets = {};
  appData.transactions.forEach(t => {
    const k = mode === "year" ? yearKey(t.date) : monthKey(t.date);
    if (!k) return;
    trendBuckets[k] = (trendBuckets[k] || 0) + Math.max(0, Number(t.amount));
  });
  const sortedBuckets = Object.keys(trendBuckets).sort();
  makeChart("chart-exp-trend", "bar", {
    labels: sortedBuckets.map(k => mode === "year" ? k : monthLabel(k)),
    datasets: [{
      label: "Spend",
      data: sortedBuckets.map(k => trendBuckets[k]),
      backgroundColor: COLORS[0]
    }]
  });

  $("#exp-table-title").textContent = `Transactions (${txns.length})`;
  renderTable("tbl-expenses", txns, [
    { key: "date", label: "Date" },
    { key: "merchant", label: "Merchant" },
    { key: "category", label: "Category" },
    { key: "subcategory", label: "Subcategory" },
    { key: "amount", label: "Amount", num: true, fmt: fmtINR },
    { key: "card", label: "Source" },
    { key: "notes", label: "Notes" }
  ], "transactions");
}
function populateExpensePeriod(mode) {
  const sel = $("#exp-period");
  const prev = sel.value;
  let opts = [];
  if (mode === "month") {
    const keys = Array.from(new Set(appData.transactions.map(t => monthKey(t.date)).filter(Boolean))).sort().reverse();
    opts = keys.map(k => ({ value: k, label: monthLabel(k) }));
  } else if (mode === "year") {
    const keys = Array.from(new Set(appData.transactions.map(t => yearKey(t.date)).filter(Boolean))).sort().reverse();
    opts = keys.map(k => ({ value: k, label: k }));
  } else if (mode === "category") {
    const keys = Array.from(new Set(appData.transactions.map(t => t.category || "Uncategorized"))).sort();
    opts = keys.map(k => ({ value: k, label: k }));
  } else {
    opts = [{ value: "", label: "All" }];
  }
  sel.innerHTML = opts.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join("");
  // Preserve user selection across re-populates if still valid
  if (prev && opts.some(o => o.value === prev)) sel.value = prev;
  sel.style.display = mode === "all" ? "none" : "";
}

/* -------------------- Planned vs Actual -------------------- */
// Maps a Planned-expense category (from Planned Expenses tab) to the transaction
// taxonomy categories that should feed its "Actual" number.
// User can override in-place via the Settings taxonomy editor by renaming, but
// this default handles the common case where planned buckets aggregate multiple
// transaction categories.
const PLANNED_CATEGORY_MAPPING = {
  "Grocery":        ["Grocery"],
  "Utility":        ["Utility"],
  "Health":         ["Medical"],
  "Luxury":         ["Travel", "Entertainment", "Shopping"],
  "Ofc":            ["Fuel", "Dining"],
  "Loan":           ["Loan", "Rent"],
  "Annual Expense": ["Insurance", "SIP", "Education", "Service", "Maid", "Investment"]
};
function txnCatsMatchingPlanned(plannedCat) {
  const cleaned = (plannedCat || "").trim();
  if (!cleaned) return [];
  if (PLANNED_CATEGORY_MAPPING[cleaned]) return PLANNED_CATEGORY_MAPPING[cleaned];
  return [cleaned]; // default: same name
}
function isTxnMappedToAnyPlanned(txnCat, plannedCats) {
  const c = (txnCat || "").toLowerCase();
  return plannedCats.some(pc =>
    txnCatsMatchingPlanned(pc).some(m => m.toLowerCase() === c)
  );
}

function findActualOverride(period, category) {
  return (appData.actual_overrides || []).find(o =>
    String(o.period) === String(period) && String(o.category) === String(category)
  );
}

function renderPlannedActual() {
  const mode = $("#pa-view-mode")?.value || "monthly";
  const scale = mode === "annual" ? "L" : "K";
  populatePlannedPeriod(mode);
  const period = $("#pa-period").value;

  // Filter transactions by period (month key or year key)
  const txns = appData.transactions.filter(t =>
    mode === "annual" ? yearKey(t.date) === period : monthKey(t.date) === period
  );

  // Aggregate planned by category from projection_segments (type=expense) — single source of truth.
  const plannedByCat = {};
  const expenseSegs = (appData.projection_segments || []).filter(s => s.type === "expense");
  expenseSegs.forEach(s => {
    const c = s.category || "Uncategorized";
    const annualV = effectiveAnnual(s);
    const v = mode === "annual" ? annualV : annualV / 12;
    plannedByCat[c] = (plannedByCat[c] || 0) + v;
  });
  if (Object.keys(plannedByCat).length === 0 && Array.isArray(appData.planned_budget)) {
    const plannedField = mode === "annual" ? "annual" : "monthly";
    appData.planned_budget.forEach(p => {
      const c = p.category || "Uncategorized";
      const v = Number(p[plannedField] || 0)
        || (mode === "annual" ? Number(p.monthly || 0) * 12 : Number(p.annual || 0) / 12);
      plannedByCat[c] = (plannedByCat[c] || 0) + v;
    });
  }
  const plannedCatsList = Object.keys(plannedByCat);

  // Aggregate actual using PLANNED_CATEGORY_MAPPING so "Health" pulls in "Medical"
  // transactions, "Luxury" pulls in Travel+Entertainment+Shopping, etc.
  // Transactions with categories that don't map to ANY planned category are kept
  // under their original name (they'll surface as UNPLANNED rows).
  const computedByCat = {};
  txns.forEach(t => {
    const txnCat = t.category || "Uncategorized";
    const targetPlanned = plannedCatsList.find(pc =>
      txnCatsMatchingPlanned(pc).some(m => m.toLowerCase() === txnCat.toLowerCase())
    );
    const bucket = targetPlanned || txnCat;
    computedByCat[bucket] = (computedByCat[bucket] || 0) + Number(t.amount);
  });

  // Apply actual overrides for this period
  const periodOverrides = (appData.actual_overrides || []).filter(o => String(o.period) === String(period));
  const overrideCats = periodOverrides.map(o => o.category);

  // Union: planned + computed + overridden categories
  const allCats = Array.from(new Set([
    ...Object.keys(plannedByCat),
    ...Object.keys(computedByCat),
    ...overrideCats
  ])).sort();

  const rows = allCats.map(c => {
    const p = plannedByCat[c] || 0;
    const computed = computedByCat[c] || 0;
    const ov = findActualOverride(period, c);
    const isOverridden = !!ov;
    const a = isOverridden ? Number(ov.amount) : computed;
    const v = a - p;
    const vPct = p > 0 ? (v / p) * 100 : (a > 0 ? Infinity : 0);
    return { category: c, planned: p, actual: a, computed, isOverridden, variance: v, variance_pct: vPct };
  });

  const sumP = rows.reduce((s, r) => s + r.planned, 0);
  const sumA = rows.reduce((s, r) => s + r.actual, 0);
  $("#pa-planned").textContent = fmtScale(sumP, scale);
  $("#pa-actual").textContent = fmtScale(sumA, scale);
  const pv = sumA - sumP;
  const vEl = $("#pa-variance");
  vEl.textContent = (pv >= 0 ? "+" : "") + fmtScale(pv, scale);
  vEl.className = "value " + (pv > 0 ? "negative" : "positive");
  $("#pa-variance-pct").textContent = sumP > 0 ? fmtPct((pv / sumP) * 100) : "—";

  // Bar chart — sorted by variance abs
  const sorted = rows.slice().sort((a,b) => Math.abs(b.variance) - Math.abs(a.variance)).slice(0, 12);
  const yFmt = (v) => fmtScale(v, scale);
  makeChart("chart-pa-bar", "bar", {
    labels: sorted.map(r => r.category),
    datasets: [
      { label: "Planned", data: sorted.map(r => r.planned), backgroundColor: COLORS[0] },
      { label: "Actual", data: sorted.map(r => r.actual), backgroundColor: COLORS[3] }
    ]
  }, {
    scales: {
      y: { ticks: { color: "#9aa5b1", font: { size: 11 }, callback: yFmt }, grid: { color: "#2d3744" } }
    }
  });

  // Table — Actual column is editable
  const tbl = $("#tbl-planned-actual");
  const scaleDiv = scale === "L" ? 100000 : 1000;
  const scaleStep = scale === "L" ? "0.01" : "0.1";
  tbl.innerHTML = `
    <thead><tr>
      <th>Category</th>
      <th class="num">Planned (₹${scale})</th>
      <th class="num">Actual (₹${scale})</th>
      <th class="num">Variance (₹${scale})</th>
      <th class="num">Variance %</th>
      <th>Status</th>
      <th class="actions"></th>
    </tr></thead>
    <tbody>
      ${rows.map(r => {
        const mappedCats = PLANNED_CATEGORY_MAPPING[r.category];
        const isAggregated = mappedCats && mappedCats.length > 0 &&
          !(mappedCats.length === 1 && mappedCats[0] === r.category);
        const mapNote = isAggregated
          ? `<div class="pa-map-note">← ${mappedCats.join(', ')}</div>`
          : '';
        return `
        <tr data-category="${escapeHtml(r.category)}" ${r.isOverridden ? 'class="actual-overridden"' : ''}>
          <td>${escapeHtml(r.category)}${mapNote}</td>
          <td class="num">${fmtScale(r.planned, scale)}</td>
          <td class="num">
            <input type="number" step="${scaleStep}" class="actual-input ${r.isOverridden ? 'overridden' : ''}"
              data-category="${escapeHtml(r.category)}"
              data-computed="${r.computed}"
              value="${(r.actual / scaleDiv).toFixed(scale === 'L' ? 2 : 2)}"
              title="${r.isOverridden ? 'Manually overridden — edit to change, click Reset to revert' : 'Computed from transactions — edit to override'}">
          </td>
          <td class="num ${r.variance > 0 ? 'diff-over' : r.variance < 0 ? 'diff-under' : 'diff-neutral'}">${r.variance >= 0 ? '+' : ''}${fmtScale(r.variance, scale)}</td>
          <td class="num ${r.variance > 0 ? 'diff-over' : r.variance < 0 ? 'diff-under' : 'diff-neutral'}">${isFinite(r.variance_pct) ? fmtPct(r.variance_pct) : 'NEW'}</td>
          <td>${statusBadge(r)}${r.isOverridden ? ' <span class="lock-icon" title="Manually overridden">✎</span>' : ''}</td>
          <td class="actions">${r.isOverridden ? `<button class="btn-mini" data-reset-actual="${escapeHtml(r.category)}">Reset</button>` : ''}</td>
        </tr>`;
      }).join("")}
    </tbody>
  `;

  // Wire Actual input changes — save as override (in rupees)
  tbl.querySelectorAll(".actual-input").forEach(inp => {
    inp.addEventListener("change", () => {
      const category = inp.dataset.category;
      const raw = Number(inp.value);
      if (isNaN(raw)) return;
      const rupees = raw * scaleDiv;
      // Upsert override
      let ov = findActualOverride(period, category);
      if (ov) {
        ov.amount = rupees;
      } else {
        appData.actual_overrides.push({
          id: nextId(appData.actual_overrides),
          period,
          category,
          amount: rupees,
          notes: ""
        });
      }
      saveAll();
      renderPlannedActual();
    });
  });

  // Wire Reset buttons — remove override, revert to computed
  tbl.querySelectorAll("[data-reset-actual]").forEach(btn => {
    btn.onclick = () => {
      const category = btn.dataset.resetActual;
      appData.actual_overrides = (appData.actual_overrides || []).filter(o =>
        !(String(o.period) === String(period) && String(o.category) === String(category))
      );
      saveAll();
      renderPlannedActual();
      toast("Reverted " + category + " to computed value");
    };
  });

  renderSuggestions(rows, period, scale);
}
function statusBadge(r) {
  if (r.planned === 0 && r.actual > 0) return `<span class="sug-tag warn">UNPLANNED</span>`;
  if (r.actual === 0 && r.planned > 0) return `<span class="sug-tag info">UNUSED</span>`;
  if (r.variance_pct > 50) return `<span class="sug-tag danger">OVER</span>`;
  if (r.variance_pct > 10) return `<span class="sug-tag warn">OVER</span>`;
  if (r.variance_pct < -50) return `<span class="sug-tag info">UNDER</span>`;
  return `<span class="sug-tag good">ON PLAN</span>`;
}
function populatePlannedPeriod(mode = "monthly") {
  const sel = $("#pa-period");
  const prev = sel.value;
  const txnKeys = appData.transactions.map(t =>
    mode === "annual" ? yearKey(t.date) : monthKey(t.date)
  ).filter(Boolean);
  const keys = Array.from(new Set(txnKeys)).sort().reverse();
  if (!keys.length) {
    sel.innerHTML = `<option value="">(no transactions)</option>`;
    return;
  }
  sel.innerHTML = keys.map(k => `<option value="${k}">${mode === "annual" ? k : monthLabel(k)}</option>`).join("");
  if (prev && keys.includes(prev)) sel.value = prev;
}
function renderSuggestions(rows, period, scale = "K") {
  const list = $("#suggestions-list");
  const sugs = [];
  const f = (v) => fmtScale(v, scale);

  // 1. Major over-spends
  rows.filter(r => r.planned > 0 && r.variance > 0 && r.variance_pct > 50)
    .sort((a,b) => b.variance - a.variance)
    .slice(0, 5)
    .forEach(r => sugs.push({
      type: "danger", tag: "OVERSPEND",
      text: `<b>${escapeHtml(r.category)}</b>: spent ${f(r.actual)} vs planned ${f(r.planned)} (${fmtPct(r.variance_pct)} over). Consider reviewing recent transactions or revising the plan.`
    }));

  // 2. Unplanned categories
  rows.filter(r => r.planned === 0 && r.actual > 1000)
    .forEach(r => sugs.push({
      type: "warn", tag: "UNPLANNED",
      text: `<b>${escapeHtml(r.category)}</b> has ${f(r.actual)} of spend but is not in your plan. Add it to Planned Budget to track properly.`
    }));

  // 3. Big underspends -> maybe move budget elsewhere
  rows.filter(r => r.planned > 5000 && r.variance < 0 && r.variance_pct < -50)
    .forEach(r => sugs.push({
      type: "info", tag: "UNDERSPEND",
      text: `<b>${escapeHtml(r.category)}</b> planned ${f(r.planned)}, used only ${f(r.actual)}. ${f(-r.variance)} could be reallocated.`
    }));

  // 4. Plan health
  const onPlan = rows.filter(r => r.planned > 0 && Math.abs(r.variance_pct) < 10);
  if (onPlan.length > 0) sugs.push({
    type: "good", tag: "ON TRACK",
    text: `${onPlan.length} categor${onPlan.length === 1 ? 'y is' : 'ies are'} within 10% of plan: ${onPlan.slice(0,5).map(r => r.category).join(", ")}${onPlan.length > 5 ? '…' : ''}`
  });

  // 5. Pace check (mid-month)
  const today = new Date();
  const periodDate = new Date(period + "-01");
  const daysInMonth = new Date(periodDate.getFullYear(), periodDate.getMonth() + 1, 0).getDate();
  const isCurrentMonth = today.getFullYear() === periodDate.getFullYear() && today.getMonth() === periodDate.getMonth();
  if (isCurrentMonth) {
    const daysElapsed = today.getDate();
    const expectedPace = daysElapsed / daysInMonth;
    const sumP = rows.reduce((s,r) => s + r.planned, 0);
    const sumA = rows.reduce((s,r) => s + r.actual, 0);
    const actualPace = sumP > 0 ? sumA / sumP : 0;
    if (actualPace > expectedPace * 1.2) {
      sugs.push({
        type: "warn", tag: "PACE",
        text: `${daysElapsed}/${daysInMonth} days in; you've used <b>${fmtPct(actualPace * 100)}</b> of monthly plan vs expected <b>${fmtPct(expectedPace * 100)}</b>. Slow down to stay on budget.`
      });
    }
  }

  if (sugs.length === 0) {
    list.innerHTML = `<li class="good"><span class="sug-tag good">PERFECT</span>No anomalies detected for this period.</li>`;
    return;
  }
  list.innerHTML = sugs.map(s => `<li class="${s.type}"><span class="sug-tag ${s.type}">${s.tag}</span>${s.text}</li>`).join("");
}

/* -------------------- Liquidity Ladder -------------------- */
function classifyLiquidity(name) {
  const n = (name || "").toLowerCase();
  if (/cash|saving|emergency|sweep/.test(n)) return "emergency";
  if (/liquid|money\s*market|mmf|ultra\s*short/.test(n)) return "short";
  if (/real\s*estate|retirement|^pf$|nps|provident|business/.test(n)) return "long";
  if (/gold|equity|mutual|stock|ulip/.test(n)) return "medium";
  if (/fd|fixed/.test(n)) return "medium"; // PPF/SSY long-term but mixed
  return "medium";
}

/* -------------------- FI key numbers on the Dashboard (the full card is on the Future tab) -------------------- */
/* -------- Road to FI (Dashboard): money you can use vs what you'd need to stop, and yearly contributions -------- */
// For each year: what you'd have at its end (your plan as entered) and what you'd need then to stop working after it
// (the same test as "FI Number Then"). Cached until your plan changes.
let fiRoadCache = { key: "", value: null };
function fiRoad(fi) {
  const start = fi.start, last = Math.min(fi.lastWork, fi.end - 1);
  const key = JSON.stringify([appData.projection_segments, appData.projection_segment_yearly, appData.assumptions, appData.loans, appData.real_estate, start]);
  if (fiRoadCache.key === key && fiRoadCache.value) return fiRoadCache.value;
  const free = fi.stopAfter != null ? fi.stopAfter : last;
  const lastYear = Math.min(fi.end - 1, start + 15, Math.max(last + 2, free + 4));
  const rows = fi.plan.filter(r => r.year <= lastYear);
  const needed = rows.map(r => {
    if (r.year > last) return null;                       // you've stopped by then anyway
    if (fi.fiThen && r.year === fi.fiThen.year) return fi.fiThen.needed;
    const ok = (T) => !simulatePlan({ payOffLoans: true, stopAfter: r.year, usableTargetAt: { year: r.year, amount: T } }).some(x => x.unpaid > 0);
    if (ok(0)) return 0;
    let lo = 0, hi = Math.max(r.usable, 1e6);
    while (!ok(hi) && hi < 1e12) hi *= 2;
    if (hi >= 1e12) return null;
    for (let k = 0; k < 40 && hi - lo > 5000; k++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
    return Math.ceil(hi / 1000) * 1000;
  });
  const contrib = (appData.projection_segments || []).filter(s => s.type === "investment")
    .map(s => ({ name: s.name || "Investment", data: rows.map(r => (r.year <= last ? Math.round(contribAtYear(s, r.year)) : 0)) }))
    .filter(c => c.data.some(v => v > 0));
  const value = { years: rows.map(r => r.year), usable: rows.map(r => r.usable), needed, contrib, last };
  fiRoadCache = { key, value };
  return value;
}
function fiRoadColor(name, i) {
  if (/\bequity\b|mutual|stock/i.test(name)) return "#8b5cf6";
  if (RETIREMENT_SEG_RE.test(name)) return "#06b6d4";
  if (/gold|silver/i.test(name)) return "#fbbf24";
  if (/bond/i.test(name)) return "#ec4899";
  if (/\bfd\b|fixed|deposit|debt/i.test(name)) return "#fb923c";
  if (REAL_ESTATE_SEG_PATTERN.test(name)) return "#84cc16";
  return ["#38bdf8", "#f43f5e", "#a78bfa", "#22d3ee", "#facc15", "#94a3b8"][i % 6];
}
function renderFIRoad(fi) {
  const card = $("#fi-road-card");
  if (!card) return;
  let road = null;
  try { road = fi && fi.plan && fi.plan.length ? fiRoad(fi) : null; } catch (e) { console.warn("Road to FI", e); }
  if (!road || !road.years.length || !(road.contrib.length || road.usable.some(v => v > 0))) { card.hidden = true; return; }
  card.hidden = false;
  const tc = themeColors();
  const fiIdx = fi.stopAfter != null ? road.years.indexOf(fi.stopAfter) : -1;
  const freeYear = fi.stopAfter != null ? fi.stopAfter + 1 : null;
  const age = freeYear != null ? ageIn(freeYear) : null;
  const cats = road.contrib.map((c, i) => ({ name: c.name, data: c.data, color: fiRoadColor(c.name, i), total: c.data.reduce((t, v) => t + v, 0) }));
  const totalIn = cats.reduce((t, c) => t + c.total, 0);
  const firstYr = road.years[0];
  const lastIn = road.years.filter((y, i) => cats.some(c => c.data[i] > 0)).pop();
  const yearTotals = road.years.map((y, i) => cats.reduce((t, c) => t + c.data[i], 0));

  // Key numbers above the chart
  const statsEl = $("#fi-road-stats");
  if (statsEl) {
    const atFree = fi.fiThen;
    statsEl.innerHTML = `
      <div class="summary"><span class="label">Free to stop from</span><span class="value">${freeYear != null ? freeYear : "Not yet"}</span><span class="meta">${freeYear != null ? (age != null ? "Age " + age + " · " : "") + "after working through " + fi.stopAfter : "See why on the Future tab"}</span></div>
      <div class="summary"><span class="label">${atFree ? "At the end of " + atFree.year : "Needed to stop now"}</span><span class="value">${atFree ? fmtINR(atFree.have) : (fi.fiNumber != null ? fmtINR(fi.fiNumber) : "—")}</span><span class="meta">${atFree ? "you'd have · " + fmtINR(atFree.needed) + " needed" : "money you can use"}</span></div>
      <div class="summary"><span class="label">You'll put in</span><span class="value">${totalIn > 0 ? fmtINR(totalIn) : "—"}</span><span class="meta">${totalIn > 0 ? firstYr + (lastIn && lastIn !== firstYr ? "–" + lastIn : "") + " · " + fmtINR(yearTotals[0]) + " this year" : "No yearly contributions in your plan"}</span></div>`;
  }
  // Legend: the two lines, then each category with what it gets in total
  const legendEl = $("#fi-road-legend");
  if (legendEl) {
    legendEl.innerHTML = `
      <span class="fr-key"><i class="fr-line" style="background:#10d9a3"></i>Money you can use</span>
      <span class="fr-key"><i class="fr-line fr-dash" style="color:#f43f5e"></i>Needed to stop that year</span>
      ${cats.map(c => `<span class="fr-key"><i class="fr-dot" style="background:${c.color}"></i>${escapeHtml(c.name)} <b>${fmtINR(c.total)}</b></span>`).join("")}`;
  }
  const note = $("#fi-road-note");
  if (note) note.textContent = (freeYear != null
    ? `The lines meet at the end of ${fi.stopAfter}: from ${freeYear} your money would last without work income. `
    : "Your money doesn't catch up with what you'd need yet. ") + `Bars are what your plan puts into each category each year while you work (right-hand scale). Values are at the end of each year.`;

  const marker = {
    id: "fiRoadMarker",
    afterDatasetsDraw(chart) {
      if (fiIdx < 0) return;
      const x = chart.scales.x.getPixelForValue(fiIdx);
      const y = chart.scales.y.getPixelForValue(road.usable[fiIdx]);
      const { top, bottom, left, right } = chart.chartArea;
      const c = chart.ctx;
      c.save();
      c.strokeStyle = "#10d9a3"; c.lineWidth = 1.5; c.setLineDash([5, 4]);
      c.beginPath(); c.moveTo(x, top + 26); c.lineTo(x, bottom); c.stroke();
      c.setLineDash([]);
      c.fillStyle = "#10d9a3"; c.strokeStyle = tc.tooltipBg; c.lineWidth = 3;
      c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill(); c.stroke();
      const label = `FI · free from ${freeYear}${age != null ? ` · age ${age}` : ""}`;
      c.font = "700 11px Inter, system-ui, sans-serif";
      const w = c.measureText(label).width + 14, h = 22;
      const bx = Math.min(Math.max(x - w / 2, left), right - w);
      c.fillStyle = "#10d9a3";
      if (c.roundRect) { c.beginPath(); c.roundRect(bx, top + 2, w, h, 7); c.fill(); } else c.fillRect(bx, top + 2, w, h);
      c.fillStyle = "#06281f"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(label, bx + w / 2, top + 2 + h / 2);
      c.restore();
    }
  };
  const maxBar = Math.max(1, ...yearTotals);
  // Short axis labels: ₹8 Cr, ₹50 L
  const axisINR = (v) => { const n = Number(v) || 0; if (n >= 1e7) return "₹" + (+(n / 1e7).toFixed(2)) + " Cr"; if (n >= 1e5) return "₹" + (+(n / 1e5).toFixed(1)) + " L"; return n ? "₹" + Math.round(n).toLocaleString("en-IN") : "₹0"; };
  const lineMax = Math.max(1, ...road.usable, ...road.needed.filter(v => v != null));
  makeChart("chart-fi-road", "bar", {
    labels: road.years.map(String),
    datasets: [
      { type: "line", label: "Money you can use", data: road.usable, yAxisID: "y", order: 0, borderColor: "#10d9a3", backgroundColor: "#10d9a3",
        fill: false, tension: 0.3, borderWidth: 3, pointRadius: 0, pointHoverRadius: 5 },
      { type: "line", label: "Needed to stop that year", data: road.needed, yAxisID: "y", order: 0, borderColor: "#f43f5e", backgroundColor: "transparent",
        borderDash: [6, 5], fill: false, tension: 0.3, borderWidth: 2.5, pointRadius: 3, pointBackgroundColor: "#f43f5e", pointHoverRadius: 5, spanGaps: false }
    ].concat(cats.map(c => ({ type: "bar", label: c.name, data: c.data, yAxisID: "y2", stack: "in", order: 1, backgroundColor: c.color + "cc",
      hoverBackgroundColor: c.color, borderRadius: 4, barPercentage: 0.62, categoryPercentage: 0.8 })))
  }, {
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: tc.tooltipBg, borderColor: tc.tooltipBorder, borderWidth: 1, titleColor: tc.text, bodyColor: tc.text, footerColor: tc.text,
        padding: 12, cornerRadius: 8, boxPadding: 6, titleFont: { size: 12, weight: "700", family: "Inter" }, bodyFont: { size: 12, family: "Inter" },
        filter: (item) => item.raw != null && !(item.dataset.type === "bar" && !item.raw),
        callbacks: {
          title: (items) => items.length ? `End of ${items[0].label}` : "",
          label: (ctx) => ` ${ctx.dataset.label}: ${fmtINR(ctx.raw)}`,
          footer: (items) => { const i = items.length ? items[0].dataIndex : -1; return i >= 0 && yearTotals[i] > 0 ? `Put in this year: ${fmtINR(yearTotals[i])}` : ""; }
        }
      }
    },
    scales: {
      x: { stacked: true, ticks: { color: tc.textDim, font: { size: 10, family: "Inter" }, maxRotation: 0, autoSkip: true }, grid: { display: false } },
      y: { position: "left", min: 0, suggestedMax: lineMax * 1.08, ticks: { color: tc.textDim, font: { size: 10, family: "Inter" }, callback: (v) => axisINR(v), maxTicksLimit: 6 },
        grid: { color: tc.grid }, title: { display: true, text: "Money", color: tc.textDim, font: { size: 10, family: "Inter" } } },
      y2: { position: "right", stacked: true, min: 0, max: maxBar * 2.6, ticks: { color: tc.textDim, font: { size: 10, family: "Inter" }, callback: (v) => (v <= maxBar * 1.05 ? axisINR(v) : ""), maxTicksLimit: 6 },
        grid: { display: false }, title: { display: true, text: "Put in each year", color: tc.textDim, font: { size: 10, family: "Inter" } } }
    }
  }, [marker]);
}

function renderDashboardFI(fi) {
  const set = (sel, t) => { const el = $(sel); if (el) el.textContent = t; };
  const ageP = (y) => (ageIn(y) == null ? "" : `Age ${ageIn(y)}`);
  const hasPlan = fi && (appData.projection_segments || []).some(s => s.type === "expense" && effectiveAnnual(s) > 0);
  if (!hasPlan) {
    ["#dash-fi-number", "#dash-fi-year", "#dash-years-to-fi", "#dash-fi-coverage", "#dash-fi-then"].forEach(sel => set(sel, "—"));
    ["#dash-fi-number-meta", "#dash-fi-year-meta", "#dash-years-to-fi-meta", "#dash-fi-coverage-meta", "#dash-fi-then-meta"].forEach(sel => set(sel, ""));
    set("#dash-fi-number-meta", "Add your expenses to see this");
    return;
  }
  set("#dash-fi-number", fi.fiNumber == null ? "—" : fmtINR(fi.fiNumber));
  set("#dash-fi-number-meta", (fi.fiNumber == null ? "Not reachable with this plan" : "Needed to stop working now") +
    (fi.expenseNow > 0 ? ` · ${fmtPctShort(fi.withdrawalPct)} rule: ${fmtINR(fi.ruleOfThumb)}` : ""));
  if (fi.stopAfter != null) {
    const n = fi.stopAfter - fi.start;
    set("#dash-years-to-fi", n === 0 ? "Now" : n + (n === 1 ? " more yr" : " more yrs"));
    set("#dash-years-to-fi-meta", n === 0 ? "You could stop today" : `Keep working through ${fi.stopAfter}`);
    set("#dash-fi-year", String(fi.stopAfter + 1));
    set("#dash-fi-year-meta", ageP(fi.stopAfter + 1) || "Add your birth year to see your age");
  } else {
    set("#dash-years-to-fi", "Not yet");
    set("#dash-years-to-fi-meta", "See why on the Future tab");
    set("#dash-fi-year", "—");
    set("#dash-fi-year-meta", "See what would fix it on the Future tab");
  }
  set("#dash-fi-then", fi.fiThen ? fmtINR(fi.fiThen.needed) : "—");
  set("#dash-fi-then-meta", fi.fiThen ? `Needed by ${fi.fiThen.year} end · ${fmtINR(fi.fiThen.neededToday)} in today's money` : "Shows once you have an FI year");
  set("#dash-fi-coverage", fi.fiNumber == null ? "—" : fmtPct(fi.coverage));
  set("#dash-fi-coverage-meta", `${fmtINR(fi.usableNow)} you can use`);
}

/* -------------------- FI card (Future tab) -------------------- */
function renderFIPanel(fi) {
  renderFIChange();
  const setIf = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
  const ageP = (y) => (ageIn(y) == null ? "" : ` (age ${ageIn(y)})`);
  const bar = $("#fi-progress-bar");
  const planEl = $("#fi-plan");
  const hasPlan = fi && (appData.projection_segments || []).some(s => s.type === "expense" && effectiveAnnual(s) > 0);
  if (!hasPlan) {
    ["#fi-number", "#years-to-fi", "#fi-coverage-big", "#fi-year", "#fi-number-then"].forEach(sel => setIf(sel, "—"));
    setIf("#fi-sub", "Add your expenses, income and investments on the Future tab to see this");
    ["#fi-number-meta", "#years-to-fi-meta", "#fi-coverage-meta", "#fi-year-meta", "#fi-number-then-meta"].forEach(sel => setIf(sel, ""));
    if (bar) bar.style.width = "0%";
    setIf("#fi-progress-label", "—");
    if (planEl) { planEl.className = "fi-plan"; planEl.textContent = ""; }
    renderFIDetails(fi);
    return;
  }
  const A = appData.assumptions || {};
  const infl = (Number(A.inflation_pct) || 6) / 100;
  setIf("#fi-sub", `Worked out from your Future tab, year by year, until ${fi.end}${ageP(fi.end)}${fi.tax && fi.tax.on ? ", after tax" : ", before tax"}`);

  setIf("#fi-number", fi.fiNumber == null ? "—" : fmtINR(fi.fiNumber));
  setIf("#fi-number-meta", (fi.fiNumber == null ? "Not reachable with this plan" : "Money you can use, needed to stop working now") +
    (fi.expenseNow > 0 ? ` · ${fmtPctShort(fi.withdrawalPct)} rule (${fmtMultiple(fi.multiple)}): ${fmtINR(fi.ruleOfThumb)}` : ""));
  const ft = fi.fiThen;
  setIf("#fi-number-then", ft ? fmtINR(ft.needed) : "—");
  setIf("#fi-number-then-meta", ft
    ? `Needed by the end of ${ft.year}, about ${fmtINR(ft.neededToday)} in today's money · you'd have ${fmtINR(ft.have)}`
    : "Shows once your plan has an FI year");

  if (fi.stopAfter != null) {
    const n = fi.stopAfter - fi.start;
    setIf("#years-to-fi", n === 0 ? "Now" : n + (n === 1 ? " more yr" : " more yrs"));
    setIf("#years-to-fi-meta", n === 0 ? "You could stop working today" : `Keep working through ${fi.stopAfter}`);
    setIf("#fi-year", String(fi.stopAfter + 1));
    const a = ageIn(fi.stopAfter + 1);
    setIf("#fi-year-meta", a == null ? "Add your birth year below to see your age" : "Age " + a);
  }
  const fx = fi.stopAfter == null ? fiFixes(fi) : null;
  if (fx) {
    setIf("#years-to-fi", "Not yet");
    setIf("#years-to-fi-meta", fx.short ? `Money runs out in ${fx.short.year}${ageP(fx.short.year)}, even working through ${fx.tryStop}` : `Not within your work years (to ${fi.lastWork})`);
    setIf("#fi-year", "—");
    setIf("#fi-year-meta", fx.fixes.length ? `See below: ${fx.fixes.length} way${fx.fixes.length === 1 ? "" : "s"} to fix it` : "See below for why");
  }

  const cov = fi.coverage;
  setIf("#fi-coverage-big", fi.fiNumber == null ? "—" : fmtPct(cov));
  setIf("#fi-coverage-meta", fi.fiNumber == null ? "" : cov >= 100
    ? `${fmtINR(fi.usableNow)} you can use: enough to stop`
    : `${fmtINR(fi.usableNow)} you can use · gap ${fmtINR(fi.fiNumber - fi.usableNow)}`);
  if (bar) bar.style.width = Math.max(0, Math.min(100, cov || 0)) + "%";
  setIf("#fi-progress-label", fi.fiNumber == null ? "—" : fmtPct(cov) + " of FI");

  if (planEl) {
    const last = fi.plan[fi.plan.length - 1];
    if (fx) {
      planEl.className = "fi-plan fi-plan-warn fi-why";
      planEl.innerHTML = fiWhyHtml(fi, fx);
      planEl.querySelectorAll("[data-fi-fix]").forEach(btn => btn.addEventListener("click", () => {
        const f = fx.fixes[Number(btn.dataset.fiFix)];
        if (f && f.applySegs) {
          const { ids, from, to, names } = f.applySegs;
          const rows = [];
          (appData.projection_segments || []).forEach(s => {
            if (!ids.includes(String(s.id))) return;
            rows.push({ id: String(s.id), from: s.end_year });
            s.end_year = typeof s.end_year === "string" ? String(to) : to;
          });
          const change = { kind: "segments", rows, to, name: `End year of ${names.join(", ")} (Income tab)`,
            fromText: String(from), toText: String(to), on: new Date().toISOString().slice(0, 10) };
          appData.assumptions = Object.assign({}, appData.assumptions, { fi_last_change: change });
          saveAll();
          renderAll();
          toast(`Changed the end year of ${names.join(", ")} from ${from} to ${to}. Undo it on the FI card if you like.`);
          return;
        }
        if (!f || !f.apply) return;
        const key = Object.keys(f.apply)[0];
        const lbl = FI_FIX_LABELS[key] || { name: key, show: (v) => String(v) };
        const had = Object.prototype.hasOwnProperty.call(appData.assumptions || {}, key);
        const change = {
          key, had, from: had ? appData.assumptions[key] : null, to: f.apply[key],
          name: lbl.name, fromText: lbl.show(had ? appData.assumptions[key] : undefined), toText: lbl.show(f.apply[key]),
          on: new Date().toISOString().slice(0, 10)
        };
        appData.assumptions = Object.assign({}, appData.assumptions, f.apply, { fi_last_change: change });
        saveAll();
        renderAll();
        toast(`Changed “${change.name}” to “${change.toText}”. Undo it on the FI card if you like.`);
      }));
    } else if (fi.planShort) {
      const s = fi.planShort;
      planEl.className = "fi-plan fi-plan-warn";
      planEl.innerHTML = `<b>Your plan as entered runs short in ${s.year}${ageP(s.year)}.</b> The money you can use runs out, leaving ${fmtINR(s.unpaid)} of that year's expenses unpaid.`;
    } else {
      const today = last.usable / Math.pow(1 + infl, fi.end - fi.start);
      planEl.className = "fi-plan fi-plan-ok";
      planEl.innerHTML = `<b>Your plan as entered lasts through ${fi.end}${ageP(fi.end)}.</b> You'd still have ${fmtINR(last.usable)} you can use, about ${fmtINR(today)} in today's money.`;
    }
  }
  renderFIDetails(fi);
}

// "How this is worked out": what counts, what doesn't, the expenses used, and the choices you can change
function renderFIDetails(fi) {
  const body = $("#fi-details-body");
  if (!body) return;
  const A = appData.assumptions || {};
  const segs = appData.projection_segments || [];
  const inv = segs.filter(s => s.type === "investment");
  const incomes = segs.filter(s => s.type === "income" && effectiveAnnual(s) > 0);
  const expenses = segs.filter(s => s.type === "expense" && effectiveAnnual(s) > 0);
  const props = appData.real_estate || [];
  const ageP = (y) => (y && ageIn(y) != null ? ` (age ${ageIn(y)})` : "");
  const names = (list) => list.map(s => escapeHtml(s.name || "")).join(", ");
  const li = (n, v) => `<li><span>${escapeHtml(n)}</span><b>${fmtINR(v)}</b></li>`;
  const work = incomes.filter(isWorkIncome);

  let usableHtml = "", lockedHtml = "", expenseHtml = "", howHtml = "", taxHtml = "";
  if (fi) {
    const usable = inv.filter(s => segRole(s) === "liquid" && Number(s.current_balance) > 0).map(s => li(s.name, Number(s.current_balance)));
    const propSeg = inv.find(s => segRole(s) === "property");
    const sold = props.filter(propertyForFI);
    if (propSeg && fi.propertyShare > 0) usable.push(li("Property you'd sell (" + sold.map(p => p.property).join(", ") + ")", Number(propSeg.current_balance) * fi.propertyShare));
    const ret = inv.filter(s => segRole(s) === "retirement");
    const retBal = ret.reduce((t, s) => t + Number(s.current_balance || 0), 0);
    const lockedOwn = inv.filter(s => segRole(s) === "locked" && Number(s.current_balance) > 0);
    const kept = props.filter(p => !propertyForFI(p));
    const annSeg = inv.find(s => segRole(s) === "annuity");
    const rate = annSeg && hasValue(annSeg.return_pct) ? Number(annSeg.return_pct) : 6;
    const pensionRow = fi.plan.find(r => r.pension > 0);
    const surplusRow = fi.plan.find((r, i) => i > 0 && r.working && r.income - r.expense - r.contrib > 0);
    usableHtml = `
      <div>
        <h4>Money you can use today · ${fmtINR(fi.usableNow)}</h4>
        <ul class="fi-how-list">${usable.join("") || "<li><span>Nothing yet</span><b>₹0</b></li>"}</ul>
        <p class="muted small">Each part grows at its own return from the Future tab.${fi.loansCleared > 0 ? ` Your loans (${fmtINR(fi.loansCleared)}) have no EMI row in your expenses, so they're paid off from this first.` : ""}</p>
      </div>`;
    lockedHtml = `
      <div>
        <h4>Not spendable yet</h4>
        <ul class="fi-how-list">${ret.length ? li(ret.map(s => s.name).join(", "), retBal) : ""}${lockedOwn.map(s => li(s.name + " (unlocks with PF/NPS)", Number(s.current_balance))).join("")}${kept.map(p => li((p.property || "Property") + " (kept)", Number(p.current_value || 0))).join("")}${!ret.length && !kept.length && !lockedOwn.length ? "<li><span>Nothing</span><b>₹0</b></li>" : ""}</ul>
        <p class="muted small">${ret.length
          ? `PF/NPS unlocks in ${fi.unlockYear || "—"}${ageP(fi.unlockYear)}. Then ${Math.round(100 - fi.annuityPct)}% becomes money you can use and ${Math.round(fi.annuityPct)}% buys a pension paying ${rate}% a year${pensionRow ? `: about ${fmtINR(pensionRow.pension)} a year from ${pensionRow.year} in your plan` : ""}. Change the year and % on the Future tab.`
          : "No PF/NPS row on the Future tab."}${lockedOwn.length ? ` ${lockedOwn.map(s => escapeHtml(s.name)).join(", ")} ${lockedOwn.length === 1 ? "is" : "are"} locked until then too (Settings → Investment categories), then all of it becomes money you can use.` : ""}${kept.length ? " Property you keep (like your home) is never spent." : ""}</p>
      </div>`;
    expenseHtml = `
      <h4>Expenses, as they are on your Future tab</h4>
      <div class="table-scroll"><table class="fi-how-table"><thead><tr><th>Expense</th><th class="num">This year</th><th class="num">Grows</th><th class="num">Until</th></tr></thead>
      <tbody>${expenses.map(s => `<tr><td>${escapeHtml(s.name || "")}</td><td class="num">${fmtINR(effectiveAnnual(s))}</td><td class="num">${Number(s.yoy_growth_pct || 0)}% a year</td><td class="num">${s.end_year || "—"}${ageP(Number(s.end_year))}</td></tr>`).join("")}</tbody></table></div>
      <p class="muted small">Each expense grows at its own rate and stops after its last year, so rent, EMIs and school fees drop out when they end. Income that isn't from work keeps coming for its own years${incomes.filter(s => !isWorkIncome(s)).length ? " (" + names(incomes.filter(s => !isWorkIncome(s))) + ")" : ""}.</p>`;
    const tx = fi.tax || taxSettings();
    const gainLines = [];
    inv.forEach(s => {
      const role = segRole(s);
      const kind = taxKind({ seg: s, role });
      if ((role !== "liquid" && role !== "locked") || (kind !== "equity" && kind !== "gains")) return;
      const src = holdingSourceFor(s);
      const rowsH = src && src.rows ? src.rows : [];
      const value = rowsH.reduce((t, r) => t + Number(r.current_value_lakh || 0) * 1e5, 0);
      const paid = rowsH.reduce((t, r) => t + (hasValue(r.invested_lakh) && Number(r.invested_lakh) > 0 ? Number(r.invested_lakh) * 1e5 : Number(r.current_value_lakh || 0) * 1e5), 0);
      if (value > 0) gainLines.push(li(s.name + ": paid " + fmtINR(paid) + ", worth " + fmtINR(value), value - paid));
    });
    const soldProps = props.filter(propertyForFI);
    if (soldProps.length) {
      const value = soldProps.reduce((t, x) => t + Number(x.current_value || 0), 0);
      const paid = soldProps.reduce((t, x) => t + (hasValue(x.acquired_cost) && Number(x.acquired_cost) > 0 ? Number(x.acquired_cost) : Number(x.current_value || 0)), 0);
      if (value > 0) gainLines.push(li("Property you'd sell: paid " + fmtINR(paid) + ", worth " + fmtINR(value), value - paid));
    }
    const rebalYr = Number(A.rebalance_year) || 0;
    taxHtml = `
      <h4>Tax${tx.on ? "" : " (switched off)"}</h4>
      <p class="muted small">${tx.on
        ? `Included, using FY 2026-27 rules. Selling equity or equity funds pays 12.5% (+4% cess) on the gain part, after the first ₹1.25L of gains each year. Gold, land and other assets pay 12.5% on the gain. FD and savings interest is taxed at ${Math.round(tx.workRate * 100)}% while you work. After you stop, interest, pension, rent (70% of it) and other income pay slab tax: nothing up to ₹12L a year, then 5% to 30%. PF/NPS comes out tax-free up to 60%; a bigger lump sum is taxed.${rebalYr ? ` Moving Equity to FD in ${rebalYr} is a sale, so its gains are taxed then.` : ""} ${tx.indexed ? "Tax limits are assumed to rise with inflation." : "Tax limits stay at today's amounts."} Vault sells enough to pay both the expense and the tax.`
        : "The numbers above ignore tax. Tick “Include tax” below to add it."}</p>
      ${tx.on ? `<ul class="fi-how-list">
        <li><span>Tax in your plan as entered, until ${fi.end}</span><b>${fmtINR(fi.taxPlanTotal || 0)}</b></li>
        ${fi.taxFirstFreeYear != null ? `<li><span>Tax in ${fi.stopAfter + 1}, your first year without work</span><b>${fmtINR(fi.taxFirstFreeYear)}</b></li>` : ""}
        ${gainLines.join("")}
      </ul>
      <p class="muted small">Gains are worked out from each holding's “Invested” amount (property: “Acquired cost”); a holding with none counts as bought at today's value. Income rows are taken as take-home pay. Rules as of Budget 2026; not tax advice.</p>` : ""}`;
    howHtml = `<p><b>The test.</b> Vault runs your Future tab one year at a time until ${fi.end}${ageP(fi.end)}. You're financially independent from the first year you could stop working, when ${work.length ? names(work) : "your work income"} and all investment contributions stop, and still pay every expense, every year, until then. Change ${fi.end} with “Years to project” on the Future tab.</p>
      <p class="muted small">Before you stop, income left over after expenses and contributions${surplusRow ? ` (${fmtINR(surplusRow.income - surplusRow.expense - surplusRow.contrib)} in ${surplusRow.year})` : ""} is ${A.leftover === "savings" ? "added to your savings" : "treated as spent"}. For comparison, the rule of thumb (${fmtMultiple(fi.multiple)} this year's expenses, a ${fmtPctShort(fi.withdrawalPct)} withdrawal rate) gives ${fmtINR(fi.ruleOfThumb)}. It ignores expenses that end, income that keeps coming and when PF/NPS unlocks, so the numbers above use your plan instead. Change the rate below.</p>`;
  }
  const maxYear = new Date().getFullYear();
  body.innerHTML = `
    ${howHtml}
    <div class="fi-how-grid">${usableHtml}${lockedHtml}</div>
    ${expenseHtml}
    ${taxHtml}
    <h4>Your choices</h4>
    <div class="fi-settings">
      <label class="field">Your birth year <input type="number" id="fi-birth-year" min="1920" max="${maxYear}" value="${birthYear() || ""}" placeholder="e.g. 1989"></label>
      <label class="field">Money left over each year, before you stop
        <select id="fi-leftover"><option value="spent">Treat as spent</option><option value="savings">Add to my savings</option></select></label>
      <label class="field">Spend first, when income falls short
        <select id="fi-withdraw-order"><option value="proportional">A bit of everything (in proportion)</option><option value="fd_first">FD &amp; savings first</option><option value="equity_first">Equity first</option><option value="tax_smart">Tax-smart: tax-free gains first</option><option value="buckets">Buckets: cash · steady · growth</option></select></label>
    </div>
    <h4>Rule of thumb</h4>
    <div class="fi-settings fi-swr-settings">
      <label class="field">Withdrawal rate (% a year) <input type="number" id="fi-swr" min="1" max="20" step="0.1" value="${fiWithdrawalPct()}"></label>
      <label class="field">Years of expenses (×) <input type="number" id="fi-swr-mult" min="5" max="100" step="0.5" value="${+(100 / fiWithdrawalPct()).toFixed(2)}"></label>
      <div class="fi-swr-out" id="fi-swr-out">${fi && fi.expenseNow > 0 ? `${fmtMultiple(fi.multiple)} × ${fmtINR(fi.expenseNow)} a year = <b>${fmtINR(fi.ruleOfThumb)}</b>` : ""}</div>
    </div>
    <p class="muted small">One setting, two ways: taking out ${fmtPctShort(fiWithdrawalPct())} a year means you need ${fmtMultiple(100 / fiWithdrawalPct())} your yearly expenses (100 ÷ ${+fiWithdrawalPct().toFixed(2)}). The 4% rule comes from 30-year retirements; for an early retirement lasting 50 years or more, many people use 3–3.5%. Your FI number above still comes from your year-by-year plan; this is shown next to it to compare.</p>
    <div class="fi-settings fi-tax-settings">
      <label class="fi-inline"><input type="checkbox" id="fi-tax-on"> Include tax</label>
      <label class="fi-inline"><input type="checkbox" id="fi-tax-indexed"> Tax limits rise with inflation</label>
      <label class="field">Tax rate on FD &amp; savings interest while you work (%) <input type="number" id="fi-tax-work-rate" min="0" max="45" step="1"></label>
    </div>
    <div class="fi-settings fi-bucket-settings" id="fi-bucket-settings"${taxSettings().order === "buckets" ? "" : " hidden"}>
      <label class="field">Cash: years of spending <input type="number" id="fi-bk-cash" min="0" max="10" step="0.5" value="${taxSettings().buckets.cash}"></label>
      <label class="field">Steady (FD, bonds): years <input type="number" id="fi-bk-steady" min="0" max="20" step="0.5" value="${taxSettings().buckets.steady}"></label>
      <label class="field">Start filling Steady: years before you stop <input type="number" id="fi-bk-glide" min="0" max="15" step="1" value="${taxSettings().buckets.glide}"></label>
      <label class="field">Bad year: equity down, or more than this % below its best <input type="number" id="fi-bk-drop" min="0" max="50" step="1" value="${taxSettings().buckets.drop}"></label>
    </div>
    <p class="muted small" id="fi-bucket-note"${taxSettings().order === "buckets" ? "" : " hidden"}>Buckets: you spend from Cash (your savings); each year Steady (FD, bonds) tops Cash back up, and equity and gold top Steady up only after a good year, so nothing is sold in a fall. Cash + Steady never take more than half your money. Before you stop, Steady fills up over your last working years.</p>
    <div class="fi-settings fi-owner-settings">
      <label class="fi-inline"><input type="checkbox" id="fi-tax-owner"${taxSettings().byOwner ? " checked" : ""}${taxSettings().on ? "" : " disabled"}> Tax each person separately: each owner of your holdings gets their own ₹1.25 lakh of tax-free equity gains and their own slab</label>
      <label class="fi-inline"><input type="checkbox" id="fi-tax-harvest"${taxSettings().harvest ? " checked" : ""}${taxSettings().on ? "" : " disabled"}> Book tax-free equity gains every year (sell and buy back up to ₹1.25 lakh of gains per person)</label>
    </div>
    <p class="muted small" id="fi-owner-note">${(() => {
      if (!taxSettings().byOwner) return "With this off, everything is taxed as yours, as before.";
      const M = taxOwnerModel(true), keys = [...new Set((appData.investments || []).map(h => M.keyOf(h.owner)))];
      return `Taxed separately: ${keys.map(k => `${escapeHtml(M.label(k))}${M.isHuf(k) ? " (HUF: slab without the ₹12 lakh rebate)" : ""}`).join(", ") || "you"}. Holdings with no owner, or owned by someone not marked “Separate taxpayer” on Family &amp; cover (a child), count as yours. Rent, pension and SCSS rows stay with you.`;
    })()}</p>
    <p class="muted small fi-tax-note">While you work, Vault doesn't sell anything, so there's no tax on gains then. But FD and savings interest is taxed every year at your slab rate, even if you leave it where it is, and that tax slows how fast they grow. Use your top rate: 30% for income above ₹24L a year, or about 34% above ₹50L (10% surcharge). Equity isn't taxed until you sell it.</p>
    ${incomes.length ? `<div class="fi-checks"><div class="fi-checks-title">Stops when I stop working</div>${incomes.map(s => `<label><input type="checkbox" data-fi-work="${escapeHtml(String(s.id))}"${isWorkIncome(s) ? " checked" : ""}> ${escapeHtml(s.name || "")} <span class="muted">${fmtINR(effectiveAnnual(s))} a year, until ${s.end_year || "—"}</span></label>`).join("")}</div>` : ""}
    ${props.length ? `<div class="fi-checks"><div class="fi-checks-title">Property I'd sell to pay for living</div>${props.map(p => `<label><input type="checkbox" data-fi-prop="${escapeHtml(String(p.id))}"${propertyForFI(p) ? " checked" : ""}> ${escapeHtml(p.property || "Property")} <span class="muted">${fmtINR(p.current_value)}</span></label>`).join("")}</div>` : ""}`;
  const lo = body.querySelector("#fi-leftover");
  if (lo) lo.value = A.leftover === "savings" ? "savings" : "spent";
  const txs = taxSettings();
  const setA = (patch) => { appData.assumptions = Object.assign({}, appData.assumptions, patch); saveAll(); renderAll(); };
  // Withdrawal rate and years of expenses move together (rate = 100 ÷ years)
  const swr = body.querySelector("#fi-swr"), swm = body.querySelector("#fi-swr-mult"), swo = body.querySelector("#fi-swr-out");
  const showSwr = (pct) => { if (swo && fi && fi.expenseNow > 0) swo.innerHTML = `${fmtMultiple(100 / pct)} × ${fmtINR(fi.expenseNow)} a year = <b>${fmtINR(fi.expenseNow * 100 / pct)}</b>`; };
  if (swr && swm) {
    swr.addEventListener("input", () => { const v = Number(swr.value); if (v >= 1 && v <= 20) { swm.value = +(100 / v).toFixed(2); showSwr(v); } });
    swm.addEventListener("input", () => { const m = Number(swm.value); if (m >= 5 && m <= 100) { swr.value = +(100 / m).toFixed(2); showSwr(100 / m); } });
    const save = (pct) => { if (pct >= 1 && pct <= 20) setA({ fi_withdrawal_pct: +pct.toFixed(4) }); else toast("Use a withdrawal rate between 1% and 20%."); };
    swr.addEventListener("change", () => save(Number(swr.value)));
    swm.addEventListener("change", () => save(100 / Number(swm.value)));
  }
  const wo = body.querySelector("#fi-withdraw-order"), ton = body.querySelector("#fi-tax-on"), tix = body.querySelector("#fi-tax-indexed"), twr = body.querySelector("#fi-tax-work-rate");
  if (wo) { wo.value = txs.order; wo.addEventListener("change", () => setA({ withdraw_order: wo.value })); }
  const bk = (id, key, lo, hi) => { const el = body.querySelector(id); if (el) el.addEventListener("change", () => { const v = Number(el.value); if (el.value !== "" && v >= lo && v <= hi) setA({ [key]: v }); else toast(`Use a number from ${lo} to ${hi}.`); }); };
  bk("#fi-bk-cash", "bucket_cash_years", 0, 10); bk("#fi-bk-steady", "bucket_steady_years", 0, 20); bk("#fi-bk-glide", "bucket_glide_years", 0, 15); bk("#fi-bk-drop", "bucket_bad_drop", 0, 50);
  const tow = body.querySelector("#fi-tax-owner"), thv = body.querySelector("#fi-tax-harvest");
  if (tow) tow.addEventListener("change", () => setA({ tax_by_owner: tow.checked }));
  if (thv) thv.addEventListener("change", () => setA({ tax_harvest: thv.checked }));
  if (ton) { ton.checked = txs.on; ton.addEventListener("change", () => setA({ tax_on: ton.checked })); }
  if (tix) { tix.checked = txs.indexed; tix.disabled = !txs.on; tix.addEventListener("change", () => setA({ tax_slabs_indexed: tix.checked })); }
  if (twr) {
    twr.value = Math.round(txs.workRate * 100); twr.disabled = !txs.on;
    twr.addEventListener("change", () => { const v = Number(twr.value); setA({ tax_work_rate: v >= 0 && v <= 45 ? v : 30 }); });
  }
  const changed = () => { saveAll(); renderAll(); };
  const by = body.querySelector("#fi-birth-year");
  if (by) by.addEventListener("change", () => {
    const v = Number(by.value);
    appData.assumptions = Object.assign({}, appData.assumptions, { birth_year: v >= 1900 && v <= maxYear ? v : "" });
    changed();
  });
  if (lo) lo.addEventListener("change", () => { appData.assumptions = Object.assign({}, appData.assumptions, { leftover: lo.value }); changed(); });
  const setChoice = (key, id, val) => {
    const cur = Object.assign({}, (appData.assumptions || {})[key] || {});
    cur[String(id)] = val;
    appData.assumptions = Object.assign({}, appData.assumptions, { [key]: cur });
    changed();
  };
  body.querySelectorAll("[data-fi-work]").forEach(cb => cb.addEventListener("change", () => setChoice("fi_work_income", cb.dataset.fiWork, cb.checked)));
  body.querySelectorAll("[data-fi-prop]").forEach(cb => cb.addEventListener("change", () => setChoice("fi_property_use", cb.dataset.fiProp, cb.checked)));
}

function renderLiquidityLadder(investmentSegs, monthlyExpense) {
  const bar = $("#liquidity-bar");
  const legend = $("#liquidity-legend");
  const insight = $("#liquidity-insight");
  if (!bar || !legend || !insight) return;

  const tiers = {
    emergency: { label: "Emergency", sub: "0-6 months · cash + savings", amount: 0, segments: [] },
    short:     { label: "Short",     sub: "6mo-2yr · liquid funds",      amount: 0, segments: [] },
    medium:    { label: "Medium",    sub: "2-7yr · equity, gold, FDs",   amount: 0, segments: [] },
    long:      { label: "Long",      sub: "7yr+ · real estate, retirement", amount: 0, segments: [] }
  };
  investmentSegs.forEach(s => {
    const tier = segRole(s) === "locked" ? "long" : classifyLiquidity(s.name);
    const bal = Number(s.current_balance || 0);
    if (bal > 0 && tiers[tier]) {
      tiers[tier].amount += bal;
      tiers[tier].segments.push(s.name);
    }
  });
  const total = Object.values(tiers).reduce((sum, t) => sum + t.amount, 0);
  if (total === 0) {
    bar.innerHTML = '';
    legend.innerHTML = '<span class="muted small">No investment balances set yet.</span>';
    insight.textContent = '';
    return;
  }

  // Stacked horizontal bar (only show tiers with > 0)
  bar.innerHTML = Object.entries(tiers).map(([key, t]) => {
    const pct = t.amount / total * 100;
    if (pct < 0.5) return ''; // skip zero
    return `<div class="liquidity-segment tier-${key}" style="width:${pct}%" title="${t.label}: ${fmtINR(t.amount)} (${pct.toFixed(1)}%)">
      <span class="liquidity-segment-label">${pct >= 8 ? fmtPct(pct) : ''}</span>
    </div>`;
  }).join('');

  legend.innerHTML = Object.entries(tiers).map(([key, t]) => {
    const pct = total > 0 ? (t.amount / total * 100) : 0;
    return `
      <div class="liquidity-leg-row">
        <span class="dot tier-${key}"></span>
        <div class="liquidity-leg-text">
          <div class="liquidity-leg-name"><b>${t.label}</b> <span class="muted small">${t.sub}</span></div>
          <div class="liquidity-leg-amt">${fmtINR(t.amount)} <span class="muted small">(${fmtPct(pct)})</span></div>
        </div>
      </div>
    `;
  }).join('');

  // Insight: flag emergency-fund gap + long-term concentration
  const insights = [];
  const emergencyTarget = monthlyExpense * 6; // 6 months
  const liquidNow = tiers.emergency.amount + tiers.short.amount;
  if (monthlyExpense > 0 && liquidNow < emergencyTarget) {
    const gap = emergencyTarget - liquidNow;
    insights.push(`⚠️ Emergency fund gap: only ${fmtINR(liquidNow)} liquid vs target ${fmtINR(emergencyTarget)} (6× monthly expenses). Build up by <b>${fmtINR(gap)}</b> in a sweep-in FD or liquid fund.`);
  }
  const longPct = total > 0 ? (tiers.long.amount / total * 100) : 0;
  if (longPct > 60) {
    insights.push(`⚠️ ${fmtPct(longPct)} of net worth is locked in long-term assets (real estate + retirement). Consider rebalancing toward liquid assets if you anticipate large expenses in the next 2-7 years.`);
  } else if (longPct < 30 && total > 1000000) {
    insights.push(`✓ Healthy mix — only ${fmtPct(longPct)} locked in long-term assets.`);
  }
  insight.innerHTML = insights.length ? insights.join("<br>") : "✓ Liquidity distribution looks healthy.";
}

/* -------------------- Income tab -------------------- */
function renderCashFlowList(type, listEl, summaryEl, opts = {}) {
  const segs = (appData.projection_segments || []).filter(s => s.type === type);
  const totalAnnual = segs.reduce((sum, s) => sum + effectiveAnnual(s), 0);
  const activeNow = segs.filter(s => {
    const sy = Number(s.start_year) || 0;
    const ey = Number(s.end_year) || 9999;
    const y = new Date().getFullYear();
    return y >= sy && y <= ey && effectiveAnnual(s) > 0;
  });
  summaryEl.innerHTML = `
    <div class="summary"><span class="label">${opts.itemsLabel || 'Items'}</span><span class="value">${segs.length}</span></div>
    <div class="summary"><span class="label">Active this year</span><span class="value">${activeNow.length}</span></div>
    <div class="summary"><span class="label">Annual ${type === 'income' ? 'Income' : 'Expense'}</span><span class="value">${fmtINR(totalAnnual)}</span></div>
    <div class="summary"><span class="label">Monthly equivalent</span><span class="value">${fmtINR(totalAnnual / 12)}</span></div>
  `;

  if (segs.length === 0) {
    listEl.innerHTML = `<div class="muted" style="padding:20px;text-align:center">No ${type} items yet. Click <b>+ Add</b> above or <b>Load Sample</b> to start.</div>`;
    return;
  }

  listEl.innerHTML = `
    <div class="table-scroll">
      <table class="data-table seg-table">
        <thead><tr>
          <th>Name</th>
          <th class="num">Monthly ₹L</th>
          <th class="num">Annual ₹L</th>
          <th class="num">YoY %</th>
          <th class="num">Start</th>
          <th class="num">End</th>
          <th>Notes</th>
          <th></th>
        </tr></thead>
        <tbody>
          ${segs.map(s => isDerivedSeg(s) ? derivedSegRow(s) : `
            <tr data-seg-id="${s.id}" class="seg-base-row">
              <td class="name-cell">${yearToggleBtn(s)}<input type="text" data-field="name" value="${escapeHtml(s.name || '')}">${ownAmountsTag(s)}</td>
              <td><input type="number" step="0.001" class="num" data-field="monthly_amount" data-lakh="1" value="${toLakh(s.monthly_amount, 3)}"></td>
              <td><input type="number" step="0.01" class="num" data-field="annual_amount" data-lakh="1" value="${toLakh(s.annual_amount)}"></td>
              <td><input type="number" step="0.5" class="num" data-field="yoy_growth_pct" value="${s.yoy_growth_pct || 0}"></td>
              <td><input type="number" class="num" data-field="start_year" value="${s.start_year || ''}"></td>
              <td><input type="number" class="num" data-field="end_year" value="${s.end_year || ''}"></td>
              <td><input type="text" data-field="notes" value="${escapeHtml(s.notes || '')}"></td>
              <td class="actions"><button class="btn-mini danger" data-del-cf="${s.id}">×</button></td>
            </tr>${yearDetailRow(s, 8)}
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  wireYearToggles(listEl, () => renderCashFlowList(type, listEl, summaryEl, opts));
  listEl.querySelectorAll(`tr[data-seg-id] input[data-field]`).forEach(inp => {
    inp.addEventListener("change", () => {
      const tr = inp.closest("tr");
      const id = tr.dataset.segId;
      const seg = appData.projection_segments.find(s => String(s.id) === String(id));
      if (!seg) return;
      const f = inp.dataset.field;
      let v = inp.value;
      if (f !== "name" && f !== "notes") v = Number(v) || 0;
      if (inp.dataset.lakh === "1") v = v * 100000;
      seg[f] = v;
      // Auto-sync monthly <-> annual
      if (f === "monthly_amount") {
        seg.annual_amount = Number(v) * 12;
        const a = tr.querySelector('[data-field="annual_amount"]');
        if (a) a.value = toLakh(seg.annual_amount);
      } else if (f === "annual_amount") {
        seg.monthly_amount = Number(v) / 12;
        const m = tr.querySelector('[data-field="monthly_amount"]');
        if (m) m.value = toLakh(seg.monthly_amount, 3);
      }
      saveAll();
      // Re-render summary (cheap)
      renderCashFlowList(type, listEl, summaryEl, opts);
    });
  });
  listEl.querySelectorAll("[data-del-cf]").forEach(btn => {
    btn.onclick = () => {
      if (!confirm("Delete this item?")) return;
      const id = btn.dataset.delCf;
      appData.projection_segments = appData.projection_segments.filter(s => String(s.id) !== String(id));
      saveAll();
      renderCashFlowList(type, listEl, summaryEl, opts);
    };
  });
}

function renderIncome() {
  const listEl = $("#income-list");
  const summaryEl = $("#income-summary");
  if (!listEl || !summaryEl) return;
  renderCashFlowList("income", listEl, summaryEl, { itemsLabel: "Income Sources" });
  // Money that actually came in (logged in Simple mode or with "+ Log Money Received")
  const received = (appData.income_received || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  renderTable("tbl-income-received", received, [
    { key: "date", label: "Date" },
    { key: "source", label: "What" },
    { key: "amount", label: "Amount", num: true, fmt: fmtINR },
    { key: "account", label: "Into" },
    { key: "notes", label: "Notes" }
  ], "income_received");
}

// User's preferred expense category order
const EXPENSE_CATEGORY_ORDER = ["Grocery", "Utility", "Health", "Luxury", "Ofc", "Loan", "Annual Expense"];

// Standard category structure that the "Apply Standard Structure" button uses
const STANDARD_EXPENSE_STRUCTURE = [
  // Grocery (monthly)
  { name: "Milk",                   category: "Grocery",        monthly: 4000,  yoy: 6 },
  { name: "Grocery",                category: "Grocery",        monthly: 10000, yoy: 6 },
  { name: "Veg",                    category: "Grocery",        monthly: 2000,  yoy: 6 },
  { name: "Fruits",                 category: "Grocery",        monthly: 5000,  yoy: 6 },
  { name: "Veg Extra",              category: "Grocery",        monthly: 1000,  yoy: 6 },
  { name: "Akshaykalpa",            category: "Grocery",        monthly: 1000,  yoy: 6 },
  { name: "Maid/Car Cleaning",      category: "Grocery",        monthly: 3700,  yoy: 5 },
  // Utility
  { name: "IGL",                    category: "Utility",        monthly: 900,   yoy: 6 },
  { name: "Mobile",                 category: "Utility",        monthly: 250,   yoy: 5 },
  { name: "Electricity",            category: "Utility",        monthly: 500,   yoy: 5 },
  { name: "Water",                  category: "Utility",        monthly: 800,   yoy: 5 },
  { name: "Wifi",                   category: "Utility",        monthly: 1450,  yoy: 5 },
  // Health
  { name: "Medicine",               category: "Health",         monthly: 10000, yoy: 7 },
  { name: "Term Insurance",         category: "Health",         monthly: 5500,  yoy: 5,  end_year: 2080 },
  // Luxury
  { name: "Travel",                 category: "Luxury",         annual: 150000, yoy: 7,  end_year: 2080 },
  { name: "Shopping",               category: "Luxury",         monthly: 6250,  yoy: 7 },
  { name: "Weekend Munching",       category: "Luxury",         monthly: 2500,  yoy: 6 },
  // Ofc
  { name: "Petrol",                 category: "Ofc",            monthly: 4000,  yoy: 6 },
  { name: "Ofc Lunch",              category: "Ofc",            monthly: 1500,  yoy: 6,  end_year: 2046, notes: "Ends at retirement" },
  // Loan
  { name: "Home Loan",              category: "Loan",           monthly: 21500, yoy: 0,  end_year: 2040 },
  { name: "House Rent",             category: "Loan",           monthly: 35000, yoy: 6,  end_year: 2046 },
  { name: "Personal Loan",          category: "Loan",           monthly: 8500,  yoy: 0,  end_year: 2040 },
  // Annual Expense
  { name: "NPS",                    category: "Annual Expense", annual: 50000,  yoy: 5,  end_year: 2046 },
  { name: "Car Insurance",          category: "Annual Expense", annual: 12000,  yoy: 5 },
  { name: "Ruby LIC",               category: "Annual Expense", annual: 24000,  yoy: 5,  end_year: 2046 },
  { name: "Car Service",            category: "Annual Expense", annual: 12000,  yoy: 6 },
  { name: "School Fees",            category: "Annual Expense", annual: 300000, yoy: 8,  end_year: 2040 },
  { name: "Extra Curricular",       category: "Annual Expense", annual: 60000,  yoy: 7,  end_year: 2040 },
  { name: "La Maintenance",         category: "Annual Expense", annual: 39600,  yoy: 6 }
];

function applyStandardExpenseStructure() {
  const existing = (appData.projection_segments || []).filter(s => s.type === "expense");
  if (existing.length > 0) {
    if (!confirm(`Replace your ${existing.length} current expense item(s) with the standard category structure (${STANDARD_EXPENSE_STRUCTURE.length} items in ${EXPENSE_CATEGORY_ORDER.length} categories)?\n\nYour income and investment data is NOT affected.`)) return;
  }
  // Remove existing expense segments, keep income + investment
  appData.projection_segments = (appData.projection_segments || []).filter(s => s.type !== "expense");
  const startYear = new Date().getFullYear();
  STANDARD_EXPENSE_STRUCTURE.forEach(e => {
    appData.projection_segments.push({
      id: nextId(appData.projection_segments),
      name: e.name,
      type: "expense",
      monthly_amount: e.monthly || 0,
      annual_amount: e.annual || (e.monthly ? e.monthly * 12 : 0),
      yoy_growth_pct: e.yoy != null ? e.yoy : 6,
      return_pct: 0,
      start_year: startYear,
      end_year: e.end_year || 2090,
      current_balance: 0,
      category: e.category,
      notes: e.notes || ""
    });
  });
  saveAll();
  renderPlannedExpenses();
  toast(`Loaded ${STANDARD_EXPENSE_STRUCTURE.length} expense items across ${EXPENSE_CATEGORY_ORDER.length} categories. Edit amounts to match your situation.`);
}

// Planned-expense categories in display order (your order first, then A–Z); "Other" holds rows with none
function plannedExpenseCats() {
  const cats = new Set((appData.projection_segments || []).filter(s => s.type === "expense").map(s => String(s.category || "").trim() || "Other"));
  return [...EXPENSE_CATEGORY_ORDER.filter(c => cats.has(c)), ...[...cats].filter(c => !EXPENSE_CATEGORY_ORDER.includes(c)).sort()];
}
// A new expense row in a category, its name box focused
function addPlannedExpense(cat, name) {
  const id = nextId(appData.projection_segments);
  appData.projection_segments.push({ id, name: name || "New item", type: "expense", monthly_amount: 0, annual_amount: 0, yoy_growth_pct: 6, return_pct: 0,
    start_year: new Date().getFullYear(), end_year: 2090, current_balance: 0, category: String(cat || "").trim() || "Other", notes: "" });
  saveAll();
  renderPlannedExpenses();
  const inp = document.querySelector(`#planned-expenses-list tr[data-seg-id="${id}"] input[data-field="${name ? "monthly_amount" : "name"}"]`);
  if (inp) { inp.scrollIntoView({ block: "center" }); inp.focus(); if (!name) inp.select(); }
  return id;
}
// "+ Add Item": pick the category first (or type a new one)
function openExpenseAddPanel() {
  const f = $("#exp-add-panel"), sel = $("#exp-add-cat");
  if (!f || !sel) return;
  const cats = plannedExpenseCats();
  sel.innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("") + `<option value="__new">+ New category…</option>`;
  sel.value = cats.includes(f.dataset.last) ? f.dataset.last : (cats[0] || "__new");
  const sync = () => { $("#exp-add-newcat-wrap").hidden = sel.value !== "__new"; };
  sel.onchange = () => { sync(); if (sel.value === "__new") $("#exp-add-newcat").focus(); };
  sync();
  f.hidden = false;
  $("#exp-add-name").value = ""; $("#exp-add-newcat").value = "";
  $("#exp-add-name").focus();
  $("#exp-add-cancel").onclick = () => { f.hidden = true; };
  f.onsubmit = (e) => {
    e.preventDefault();
    const cat = sel.value === "__new" ? $("#exp-add-newcat").value.trim() : sel.value;
    if (!cat) { toast("Type a name for the new category", "warn"); $("#exp-add-newcat").focus(); return; }
    const known = plannedExpenseCats().find(c => c.toLowerCase() === cat.toLowerCase());   // "insurance" → your "Insurance"
    f.dataset.last = known || cat;
    f.hidden = true;
    addPlannedExpense(known || cat, $("#exp-add-name").value.trim());
    toast(`Added to ${known || cat}. Fill in the monthly or annual amount.`);
  };
}

function renderPlannedExpenses() {
  const listEl = $("#planned-expenses-list");
  const summaryEl = $("#planned-exp-summary");
  if (!listEl || !summaryEl) return;

  const segs = (appData.projection_segments || []).filter(s => s.type === "expense");

  // Summary
  const totalAnnual = segs.reduce((sum, s) => sum + effectiveAnnual(s), 0);
  const activeNow = segs.filter(s => {
    const sy = Number(s.start_year) || 0;
    const ey = Number(s.end_year) || 9999;
    const y = new Date().getFullYear();
    return y >= sy && y <= ey && effectiveAnnual(s) > 0;
  });
  summaryEl.innerHTML = `
    <div class="summary"><span class="label">Items</span><span class="value">${segs.length}</span></div>
    <div class="summary"><span class="label">Active this year</span><span class="value">${activeNow.length}</span></div>
    <div class="summary"><span class="label">Annual Expense</span><span class="value">${fmtINR(totalAnnual)}</span></div>
    <div class="summary"><span class="label">Monthly equivalent</span><span class="value">${fmtINR(totalAnnual / 12)}</span></div>
  `;

  if (segs.length === 0) {
    listEl.innerHTML = `
      <div class="muted" style="padding:30px;text-align:center">
        <p>No expense items yet.</p>
        <button class="btn primary" id="btn-apply-exp-structure-empty">Apply Standard Category Structure</button>
        <p class="small" style="margin-top:8px">Loads 29 sample items across 7 categories (Grocery, Utility, Health, Luxury, Ofc, Loan, Annual Expense). Edit amounts after loading.</p>
      </div>
    `;
    $("#btn-apply-exp-structure-empty")?.addEventListener("click", applyStandardExpenseStructure);
    return;
  }

  // Group by category
  const groups = {};
  segs.forEach(s => {
    const cat = s.category || "Other";
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(s);
  });
  const orderedCats = [
    ...EXPENSE_CATEGORY_ORDER.filter(c => groups[c]),
    ...Object.keys(groups).filter(c => !EXPENSE_CATEGORY_ORDER.includes(c)).sort()
  ];

  listEl.innerHTML = orderedCats.map(cat => {
    const items = groups[cat] || [];
    const catTotal = items.reduce((sum, s) => sum + effectiveAnnual(s), 0);
    return `
      <div class="exp-group">
        <div class="exp-group-head">
          <h4>${escapeHtml(cat)} <span class="exp-group-count">${items.length}</span></h4>
          <div class="exp-group-meta">
            <span class="muted small">${(() => {
              const gRows = items.filter(isGoalSeg).sort((a, b) => Number(a.start_year) - Number(b.start_year)), ng = gRows[0];
              const goalTxt = ng ? `goals: next ${fmtINR(Number(ng.annual_amount) || 0)} in ${escapeHtml(String(ng.start_year))}` : "";
              return catTotal > 0 || !ng ? `Annual ${fmtINR(catTotal)} · Monthly ${fmtINR(catTotal / 12)}${goalTxt ? ` · ${goalTxt}` : ""}` : goalTxt.charAt(0).toUpperCase() + goalTxt.slice(1);
            })()}</span>
            ${items.every(isPolicySeg) ? `<a href="#" class="btn btn-sm ghost" data-goto-family>Change cover on Family &amp; cover</a>` : items.every(isGoalSeg) ? `<a href="#" class="btn btn-sm ghost" data-goto-goals>Change on Goals</a>` : ""}<button class="btn btn-sm" data-add-cat="${escapeHtml(cat)}">+ Add to ${escapeHtml(cat)}</button>
          </div>
        </div>
        ${items.some(isPolicySeg) ? policyOverlapNote() : ""}
        <div class="table-scroll">
          <table class="data-table seg-table">
            <thead><tr>
              <th>Sub-category</th>
              <th class="num">Monthly ₹L</th>
              <th class="num">Annual ₹L</th>
              <th class="num">YoY %</th>
              <th class="num">Start</th>
              <th class="num">End</th>
              <th>Notes</th>
              <th>Category</th>
            </tr></thead>
            <tbody>
              ${items.map(s => isDerivedSeg(s) ? derivedSegRow(s) : `
                <tr data-seg-id="${s.id}" class="seg-base-row">
                  <td class="name-cell">${yearToggleBtn(s)}<input type="text" data-field="name" value="${escapeHtml(s.name || '')}">${ownAmountsTag(s)}</td>
                  <td><input type="number" step="0.001" class="num" data-field="monthly_amount" data-lakh="1" value="${toLakh(s.monthly_amount, 3)}"></td>
                  <td><input type="number" step="0.01" class="num" data-field="annual_amount" data-lakh="1" value="${toLakh(s.annual_amount)}"></td>
                  <td><input type="number" step="0.5" class="num" data-field="yoy_growth_pct" value="${s.yoy_growth_pct || 0}"></td>
                  <td><input type="number" class="num" data-field="start_year" value="${s.start_year || ''}"></td>
                  <td><input type="number" class="num" data-field="end_year" value="${s.end_year || ''}"></td>
                  <td><input type="text" data-field="notes" value="${escapeHtml(s.notes || '')}"></td>
                  <td class="actions"><select class="seg-cat-move" data-move-cat="${s.id}" title="Move to another category" aria-label="Category">${orderedCats.map(c => `<option value="${escapeHtml(c)}"${c === cat ? " selected" : ""}>${escapeHtml(c)}</option>`).join("")}<option value="__new">+ New category…</option></select><button class="btn-mini danger" data-del-cf="${s.id}">×</button></td>
                </tr>${yearDetailRow(s, 8)}
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }).join('');

  wireYearToggles(listEl, renderPlannedExpenses);
  // Wire inputs (reuse same change logic)
  listEl.querySelectorAll(`tr[data-seg-id] input[data-field]`).forEach(inp => {
    inp.addEventListener("change", () => {
      const tr = inp.closest("tr");
      const id = tr.dataset.segId;
      const seg = appData.projection_segments.find(s => String(s.id) === String(id));
      if (!seg) return;
      const f = inp.dataset.field;
      let v = inp.value;
      if (f !== "name" && f !== "notes" && f !== "category") v = Number(v) || 0;
      if (inp.dataset.lakh === "1") v = v * 100000;
      seg[f] = v;
      if (f === "monthly_amount") {
        seg.annual_amount = Number(v) * 12;
        const a = tr.querySelector('[data-field="annual_amount"]');
        if (a) a.value = toLakh(seg.annual_amount);
      } else if (f === "annual_amount") {
        seg.monthly_amount = Number(v) / 12;
        const m = tr.querySelector('[data-field="monthly_amount"]');
        if (m) m.value = toLakh(seg.monthly_amount, 3);
      }
      saveAll();
      // Lightweight re-render to update summary + group totals
      renderPlannedExpenses();
    });
  });
  listEl.querySelectorAll("[data-del-cf]").forEach(btn => {
    btn.onclick = () => {
      if (!confirm("Delete this expense item?")) return;
      const id = btn.dataset.delCf;
      appData.projection_segments = appData.projection_segments.filter(s => String(s.id) !== String(id));
      saveAll();
      renderPlannedExpenses();
    };
  });
  listEl.querySelectorAll("[data-add-cat]").forEach(btn => {
    btn.onclick = () => addPlannedExpense(btn.dataset.addCat);
  });
  listEl.querySelectorAll("[data-move-cat]").forEach(sel => {
    const seg = appData.projection_segments.find(s => String(s.id) === String(sel.dataset.moveCat));
    const move = (to) => {
      to = String(to || "").trim();
      if (!seg || !to) { renderPlannedExpenses(); return; }
      const known = plannedExpenseCats().find(c => c.toLowerCase() === to.toLowerCase()) || to;
      seg.category = known;
      saveAll();
      renderPlannedExpenses();
      toast(`Moved ${seg.name || "the item"} to ${known}`);
    };
    sel.onchange = () => {
      if (sel.value !== "__new") { move(sel.value); return; }
      const inp = document.createElement("input");           // type a new category in place
      inp.type = "text"; inp.className = "seg-cat-move"; inp.placeholder = "New category"; inp.setAttribute("aria-label", "New category");
      sel.replaceWith(inp); inp.focus();
      let done = false;
      const finish = (ok) => { if (done) return; done = true; ok && inp.value.trim() ? move(inp.value) : renderPlannedExpenses(); };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
      inp.addEventListener("blur", () => finish(true));
    };
  });
}

function addCashFlowItem(type, name) {
  const startY = new Date().getFullYear();
  appData.projection_segments.push({
    id: nextId(appData.projection_segments),
    name: name || "New " + type,
    type,
    monthly_amount: 0,
    annual_amount: 0,
    yoy_growth_pct: type === "income" ? 8 : 6,
    return_pct: 0,
    start_year: startY,
    end_year: type === "income" ? 2046 : 2090,
    current_balance: 0,
    notes: ""
  });
  saveAll();
}

/* -------- Goals -------- */
function computeGoalStatus(g) {
  const currentYear = new Date().getFullYear();
  const years = Math.max(0, Number(g.target_year) - currentYear);
  const r = (Number(g.expected_return_pct) || 8) / 100;
  const target = Number(g.target_amount) || 0;
  const current = Number(g.current_allocation) || 0;
  const monthly = Number(g.monthly_contribution) || 0;

  // Future value of current balance compounding
  const fvCurrent = current * Math.pow(1 + r, years);
  // FV of monthly contributions (annuity due, approximated as ordinary annuity * 12 months)
  const fvContrib = monthly > 0 && r > 0
    ? monthly * 12 * (Math.pow(1 + r, years) - 1) / r
    : monthly * 12 * years;

  const projected = fvCurrent + fvContrib;
  const gap = target - projected;
  const onTrackPct = target > 0 ? Math.min(200, (projected / target) * 100) : 0;
  const currentPct = target > 0 ? (current / target) * 100 : 0;

  // Required monthly to hit target exactly
  const remaining = Math.max(0, target - fvCurrent);
  const requiredMonthly = r > 0 && years > 0
    ? remaining * r / (12 * (Math.pow(1 + r, years) - 1))
    : (years > 0 ? remaining / (12 * years) : 0);

  let status = "ON TRACK";
  if (years === 0) status = target > current ? "DUE NOW" : "ACHIEVED";
  else if (projected >= target * 1.1) status = "AHEAD";
  else if (projected >= target * 0.9) status = "ON TRACK";
  else if (projected >= target * 0.6) status = "BEHIND";
  else status = "FAR BEHIND";

  return { years, target, current, monthly, projected, gap, onTrackPct, currentPct, requiredMonthly, status };
}

function renderGoals() {
  const goals = appData.goals || [];
  const list = $("#goals-list");
  const summary = $("#goals-summary");
  if (!list || !summary) return;

  if (goals.length === 0) {
    summary.innerHTML = '';
    list.innerHTML = `
      <div style="padding:6px 2px">
        <p class="muted">Saving towards something in its own pot of money? Add a savings goal to track it. Savings goals aren't counted as expenses in your plan; family goals above are.</p>
      </div>
    `;
    return;
  }

  // Summary: total target, total current, projected total, on-track count
  const totalTarget = goals.reduce((s, g) => s + (Number(g.target_amount) || 0), 0);
  const totalCurrent = goals.reduce((s, g) => s + (Number(g.current_allocation) || 0), 0);
  const totalMonthly = goals.reduce((s, g) => s + (Number(g.monthly_contribution) || 0), 0);
  const statuses = goals.map(g => computeGoalStatus(g).status);
  const onTrackCount = statuses.filter(s => s === "ON TRACK" || s === "AHEAD" || s === "ACHIEVED").length;

  summary.innerHTML = `
    <div class="summary"><span class="label">Total Goals</span><span class="value">${goals.length}</span></div>
    <div class="summary"><span class="label">Combined Target</span><span class="value">${fmtINR(totalTarget)}</span></div>
    <div class="summary"><span class="label">Current Allocated</span><span class="value">${fmtINR(totalCurrent)}</span></div>
    <div class="summary"><span class="label">Total Monthly Contrib</span><span class="value">${fmtINR(totalMonthly)}</span></div>
    <div class="summary"><span class="label">On Track</span><span class="value">${onTrackCount} / ${goals.length}</span></div>
  `;

  // Sort by target_year (nearest first)
  const sorted = goals.slice().sort((a, b) => Number(a.target_year) - Number(b.target_year));
  list.innerHTML = sorted.map(g => {
    const s = computeGoalStatus(g);
    const statusClass = ({
      "ACHIEVED": "good", "AHEAD": "good", "ON TRACK": "good",
      "BEHIND": "warn", "FAR BEHIND": "danger", "DUE NOW": "danger"
    })[s.status] || "neutral";
    const pri = (g.priority || "").toLowerCase();
    const priClass = pri === "high" ? "high" : pri === "low" ? "low" : "medium";
    const gapText = s.gap > 0
      ? `Need <b>${fmtINR(s.gap)}</b> more`
      : `Surplus <b>${fmtINR(-s.gap)}</b>`;
    return `
      <div class="card goal-card" data-goal-id="${g.id}">
        <div class="goal-head">
          <div class="goal-title">
            <h3>${escapeHtml(g.name)}</h3>
            <span class="pri-pill pri-${priClass}">${escapeHtml(g.priority || "medium")}</span>
          </div>
          <div class="goal-target-block">
            <div class="goal-target-amount">${fmtINR(s.target)}</div>
            <div class="goal-target-year">by ${g.target_year} · ${s.years} ${s.years === 1 ? "yr" : "yrs"} left</div>
          </div>
          <span class="goal-status status-${statusClass}">${s.status}</span>
        </div>
        <div class="goal-progress" title="Projected coverage at target year">
          <div class="goal-progress-bar status-${statusClass}" style="width:${Math.min(100, s.onTrackPct)}%"></div>
          <div class="goal-progress-marker" style="left:${Math.min(99, s.currentPct)}%" title="Currently allocated"></div>
        </div>
        <div class="goal-progress-legend">
          <span><span class="dot now"></span>Now (${fmtPct(s.currentPct)})</span>
          <span><span class="dot proj"></span>Projected at ${g.target_year} (${fmtPct(Math.min(200, s.onTrackPct))})</span>
        </div>
        <div class="goal-stats">
          <div class="goal-stat"><span class="lbl">Current</span><span class="val">${fmtINR(s.current)}</span></div>
          <div class="goal-stat"><span class="lbl">Monthly Contrib</span><span class="val">${fmtINR(s.monthly)}</span></div>
          <div class="goal-stat"><span class="lbl">Required/mo</span><span class="val">${fmtINR(s.requiredMonthly)}</span></div>
          <div class="goal-stat"><span class="lbl">Projected</span><span class="val">${fmtINR(s.projected)}</span></div>
          <div class="goal-stat"><span class="lbl">Return Assumed</span><span class="val">${fmtPct(Number(g.expected_return_pct) || 8)}</span></div>
          <div class="goal-stat"><span class="lbl">Gap</span><span class="val ${s.gap > 0 ? 'text-danger' : 'text-success'}">${gapText}</span></div>
        </div>
        ${g.linked_segment ? `<div class="goal-linked muted small">Linked to segment: <b>${escapeHtml(g.linked_segment)}</b></div>` : ''}
        ${g.notes ? `<div class="goal-notes muted small">${escapeHtml(g.notes)}</div>` : ''}
        <div class="goal-actions">
          <button class="btn ghost btn-sm" data-edit-goal="${g.id}">Edit</button>
          <button class="btn ghost btn-sm" data-del-goal="${g.id}">Delete</button>
        </div>
      </div>
    `;
  }).join("");

  list.querySelectorAll("[data-edit-goal]").forEach(btn => {
    btn.onclick = () => openEditModal("goals", btn.dataset.editGoal);
  });
  list.querySelectorAll("[data-del-goal]").forEach(btn => {
    btn.onclick = () => {
      if (!confirm("Delete this goal?")) return;
      appData.goals = appData.goals.filter(g => String(g.id) !== String(btn.dataset.delGoal));
      saveAll();
      renderGoals();
      toast("Deleted");
    };
  });
}

/* -------------------- Future Projections -------------------- */
function applyRealReturnAdjustment(series) {
  const isReal = $("#real-return-toggle")?.checked || false;
  if (!isReal) return series;
  const inflation = (Number(appData.assumptions.inflation_pct) || 6) / 100;
  const startYear = new Date().getFullYear();
  return series.map(r => {
    const yrOff = Number(r.year) - startYear;
    if (yrOff <= 0) return r;
    const factor = Math.pow(1 + inflation, yrOff);
    return Object.assign({}, r, {
      total_assets_lakh: +(Number(r.total_assets_lakh) / factor).toFixed(2),
      usable_lakh: r.usable_lakh != null ? +(Number(r.usable_lakh) / factor).toFixed(2) : undefined,
      short_lakh: r.short_lakh != null ? +(Number(r.short_lakh) / factor).toFixed(2) : undefined,
      tax_lakh: r.tax_lakh != null ? +(Number(r.tax_lakh) / factor).toFixed(2) : undefined,
      annual_expense_lakh: +(Number(r.annual_expense_lakh) / factor).toFixed(2),
      annual_income_lakh: +(Number(r.annual_income_lakh) / factor).toFixed(2),
      annual_investment_contrib_lakh: r.annual_investment_contrib_lakh != null
        ? +(Number(r.annual_investment_contrib_lakh) / factor).toFixed(2)
        : undefined,
      net_change_lakh: +(Number(r.net_change_lakh) / factor).toFixed(2)
    });
  });
}

function renderProjections() {
  // Auto-refresh investment segment balances from Investments + Real Estate tabs first
  autoSyncSegmentBalances();
  ensurePensionAnnuitySegment();
  const setVal = (sel, v) => { const el = $(sel); if (el) el.value = v; };
  setVal("#assump-return", appData.assumptions.return_pct);
  setVal("#assump-inflation", appData.assumptions.inflation_pct);
  setVal("#assump-expense", appData.assumptions.annual_expense);
  setVal("#assump-years", appData.assumptions.years);
  setVal("#assump-rebalance-year", appData.assumptions.rebalance_year || 2049);
  setVal("#assump-nps-unlock-year", appData.assumptions.nps_unlock_year || 2049);
  setVal("#assump-nps-annuity-pct", hasValue(appData.assumptions.nps_annuity_pct) ? appData.assumptions.nps_annuity_pct : 40);
  setVal("#assump-birth-year", birthYear() || "");
  setVal("#assump-leftover", appData.assumptions.leftover === "savings" ? "savings" : "spent");

  // An empty account stays empty: no sample plan is loaded into it (use “Load Sample Data” on purpose)

  // Financial independence (the full card lives here; the Dashboard shows the key numbers)
  let fi = null;
  try { fi = fiAnalysis(); } catch (e) { console.warn("FI compute failed:", e); }
  renderFIPanel(fi);
  if (window.VaultPull) { try { VaultPull.render(fi); } catch (e) { console.warn("After FI pulls", e); } }
  if (window.VaultMix) { try { VaultMix.render(fi); } catch (e) { console.warn("Mix simulator", e); } }

  // Run projection (segment-driven, respects locked rows)
  const series = computeProjection();
  // Persist computed values back to future_projections (preserving locks)
  appData.future_projections = series.map(r => ({
    id: r.id, year: r.year, age: r.age, phase: r.phase,
    total_assets_lakh: r.total_assets_lakh,
    annual_expense_lakh: r.annual_expense_lakh,
    annual_income_lakh: r.annual_income_lakh,
    net_change_lakh: r.net_change_lakh,
    locked: r.locked || "",
    notes: r.notes || ""
  }));

  // Apply real-return adjustment for display (does not modify saved data)
  const displaySeries = applyRealReturnAdjustment(series);
  const isReal = $("#real-return-toggle")?.checked || false;
  const realSuffix = isReal ? " · today's ₹" : "";
  // Mark the FI year: the first year you could stop working and never run short
  const fiYear = fi && fi.stopAfter != null ? fi.stopAfter + 1 : null;
  const fiIdx = fiYear ? displaySeries.findIndex(r => r.year === fiYear) : -1;
  const fiAge = fiYear ? ageIn(fiYear) : null;
  const note = $("#proj-fi-note");
  if (note) note.textContent = fiIdx >= 0 ? `The purple line marks your FI year, ${fiYear}${fiAge != null ? ` (age ${fiAge})` : ""}: from then you could stop working and your money would last.` : "No FI year in this plan yet: the FI card above says why.";
  const fiMarker = {
    id: "fiMarker",
    afterDatasetsDraw(chart) {
      if (fiIdx < 0) return;
      const x = chart.scales.x.getPixelForValue(fiIdx);
      const { top, bottom, left, right } = chart.chartArea;
      const c = chart.ctx;
      c.save();
      c.strokeStyle = "#8b5cf6"; c.lineWidth = 1.5; c.setLineDash([5, 4]);
      c.beginPath(); c.moveTo(x, top); c.lineTo(x, bottom); c.stroke();
      c.setLineDash([]);
      const label = `FI ${fiYear}${fiAge != null ? ` · age ${fiAge}` : ""}`;
      c.font = "600 11px Inter, system-ui, sans-serif";
      const w = c.measureText(label).width + 12, h = 20;
      const bx = Math.min(Math.max(x - w / 2, left), right - w);
      c.fillStyle = "#8b5cf6";
      if (c.roundRect) { c.beginPath(); c.roundRect(bx, top + 4, w, h, 6); c.fill(); } else c.fillRect(bx, top + 4, w, h);
      c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(label, bx + w / 2, top + 4 + h / 2);
      c.restore();
    }
  };
  makeChart("chart-projection", "line", {
    labels: displaySeries.map(r => r.year),
    datasets: [{
      label: "Net Worth (₹L)" + realSuffix,
      data: displaySeries.map(r => Number(r.total_assets_lakh) || 0),
      borderColor: COLORS[1],
      backgroundColor: "rgba(52,211,153,0.15)",
      fill: true, tension: 0.3
    }, {
      label: "Money you can use (₹L)" + realSuffix,
      data: displaySeries.map(r => Number(r.usable_lakh) || 0),
      borderColor: COLORS[2],
      backgroundColor: "transparent",
      borderDash: [5, 4],
      tension: 0.3
    }, {
      label: "Annual Income (₹L)" + realSuffix,
      data: displaySeries.map(r => Number(r.annual_income_lakh) || 0),
      borderColor: COLORS[0],
      backgroundColor: "transparent",
      tension: 0.3
    }, {
      label: "Annual Expense (₹L)" + realSuffix,
      data: displaySeries.map(r => Number(r.annual_expense_lakh) || 0),
      borderColor: COLORS[3],
      backgroundColor: "transparent",
      tension: 0.3
    }]
  }, {}, [fiMarker]);

  // Editable projection table (uses displaySeries so values match the chart)
  renderProjectionTable(displaySeries);
}

// A change you typed for one year (▶ on the Future tab)
function findYearlyOverride(segId, year) {
  return (appData.projection_segment_yearly || []).find(o =>
    !isCarryRule(o) && String(o.segment_id) === String(segId) && Number(o.year) === Number(year)
  );
}
// "From this year on" rules (▶ on the Future tab): an amount from a year, growing by its own % a year,
// until a later rule. Years you typed yourself still win.
function isCarryRule(o) { return !!o && (o.carry === true || o.carry === "true" || o.carry === "on" || o.carry === 1); }
function carryRules(segId) {
  return (appData.projection_segment_yearly || []).filter(o => isCarryRule(o) && String(o.segment_id) === String(segId))
    .sort((a, b) => Number(a.year) - Number(b.year));
}
function carryRuleFor(segId, year) {
  let found = null;
  carryRules(segId).forEach(o => { if (Number(o.year) <= Number(year)) found = o; });
  return found;
}
// The amount for a year without a single-year change: a "from this year on" rule, else base + yearly growth
function plannedAmount(seg, year) {
  const rule = carryRuleFor(seg.id, year);
  if (rule) return Number(rule.annual_amount || 0) * Math.pow(1 + (Number(rule.growth_pct) || 0) / 100, year - Number(rule.year));
  const sy = Number(seg.start_year) || 0;
  return effectiveAnnual(seg) * Math.pow(1 + Number(seg.yoy_growth_pct || 0) / 100, year - sy);
}
function effectiveAnnual(seg) {
  // Your own health cover "after work" (Family & cover) costs nothing today: simulatePlan adds it once work stops
  if (seg.contrib_source === "policies-after-work") return 0;
  if (seg.contrib_source === "goals") return 0;   // one-off family goals aren't a yearly amount: goalAmountAt gives each year's cost
  // Monthly takes precedence if non-zero; else use annual_amount.
  // (After auto-sync in the editor, both should agree anyway.)
  const monthly = Number(seg.monthly_amount || 0);
  const annual = Number(seg.annual_amount || 0);
  return monthly > 0 ? monthly * 12 : annual;
}
// Display helpers for lakh-formatted inputs (storage stays in rupees)
const toLakh = (rupees, decimals = 2) => (Number(rupees || 0) / 100000).toFixed(decimals);
const fromLakh = (lakhs) => Number(lakhs || 0) * 100000;
function contribAtYear(seg, year) {
  if (seg.contrib_source === "goals") return goalAmountAt(seg, year);
  if (seg.contrib_source === "policies-after-work" && year <= lastWorkYear()) return 0;   // own health cover once work stops
  const sy = Number(seg.start_year) || 0;
  const ey = Number(seg.end_year) || 9999;
  if (year < sy || year > ey) return 0;
  // A single-year change first, then a "from this year on" rule, then base + yearly growth
  const ov = findYearlyOverride(seg.id, year);
  if (ov && ov.annual_amount !== "" && ov.annual_amount != null && !isNaN(Number(ov.annual_amount))) {
    return Number(ov.annual_amount);
  }
  return plannedAmount(seg, year);
}
// A family goal (Goals tab): its first-year cost, rising each year, in the years it happens (once, every year, or every N years)
function goalAmountAt(seg, year) {
  const sy = Number(seg.start_year) || 0, ey = Number(seg.end_year) || sy, every = Number(seg.every_years) || 0;
  if (year < sy || year > ey) return 0;
  if (every === 0 && year !== sy) return 0;
  if (every > 1 && (year - sy) % every !== 0) return 0;
  return Number(seg.annual_amount || 0) * Math.pow(1 + Number(seg.yoy_growth_pct || 0) / 100, year - sy);
}
function returnAtYear(seg, year) {
  const ov = findYearlyOverride(seg.id, year);
  if (ov && ov.return_pct !== "" && ov.return_pct != null && !isNaN(Number(ov.return_pct))) {
    return Number(ov.return_pct) / 100;
  }
  return Number(seg.return_pct || 0) / 100;
}

/* -------- One year-by-year engine: the Future tab, the FI card and Monte Carlo -------- */
// What each Future-tab row is. Names decide by default; the FI card's settings can override.
const RETIREMENT_SEG_RE = /retirement|\bpf\b|\bepf\b|\bvpf\b|\bnps\b|provident/i;
const ANNUITY_SEG_RE = /pension|annuity/i;
const WORK_INCOME_RE = /salary|bonus|business|consult|freelanc|wage|\bjob\b|stipend|commission|incentive|professional/i;
const SELLABLE_PROPERTY_RE = /plot|land|farm|agri|shop|commercial|office|godown|warehouse/i;

function birthYear() {
  const A = appData.assumptions || {};
  const b = Number(A.birth_year);
  if (b >= 1900 && b <= 2100) return b;
  const u = Number(A.nps_unlock_year);
  return u >= 1960 ? u - 60 : null;        // PF/NPS unlock at 60, so the unlock year tells us
}
function ageIn(year) { const b = birthYear(); return b ? year - b : null; }
function retirementUnlockYear() {
  const u = Number((appData.assumptions || {}).nps_unlock_year);
  if (u) return u;
  const b = birthYear();
  return b ? b + 60 : null;
}
function annuityShare() {
  const v = (appData.assumptions || {}).nps_annuity_pct;
  return hasValue(v) ? Math.max(0, Math.min(100, Number(v))) / 100 : 0.4;
}
function segRole(s) {
  const cc = customCategoryOf(s);
  if (cc) return cc.spendable === false ? "locked" : "liquid";     // your own category: locked until 60 if you say so
  const n = s.name || "";
  if (ANNUITY_SEG_RE.test(n)) return "annuity";
  if (REAL_ESTATE_SEG_PATTERN.test(n)) return "property";
  if (RETIREMENT_SEG_RE.test(n)) return "retirement";
  return "liquid";
}
function fiChoice(key, id) {
  const o = (appData.assumptions || {})[key] || {};
  const v = o[String(id)];
  return v === true || v === false ? v : null;
}
// Income that stops when you stop working (salary, bonus…). Rent, SCSS, pensions keep coming.
function isWorkIncome(s) {
  const v = fiChoice("fi_work_income", s.id);
  return v !== null ? v : WORK_INCOME_RE.test(s.name || "");
}
// A property you'd sell to pay for life after work (land, a plot). Your home isn't, unless you say so.
function propertyForFI(p) {
  const v = fiChoice("fi_property_use", p.id);
  return v !== null ? v : SELLABLE_PROPERTY_RE.test(p.property || "");
}
function sellablePropertyShare() {
  const props = appData.real_estate || [];
  const total = props.reduce((s, p) => s + Number(p.current_value || 0), 0);
  if (total <= 0) return 0;
  return props.filter(propertyForFI).reduce((s, p) => s + Number(p.current_value || 0), 0) / total;
}
// Loans with no EMI row in your expenses: count them as cleared from your money at the start
function loansWithoutEmiRow() {
  const exp = (appData.projection_segments || []).filter(s => s.type === "expense");
  if (exp.some(s => /\bemi\b|loan/i.test(s.name || ""))) return 0;
  return (appData.loans || []).reduce((s, l) => s + Math.max(0, Number(l.outstanding || 0)), 0);
}
function lastWorkYear(stopAfter) {
  const start = new Date().getFullYear();
  const ends = (appData.projection_segments || []).filter(s => s.type === "income" && isWorkIncome(s) && effectiveAnnual(s) > 0)
    .map(s => Number(s.end_year) || start);
  let y = ends.length ? Math.max(...ends) : start;
  if (stopAfter != null) y = Math.min(y, stopAfter);
  return Math.max(start, y);
}
function phaseFor(year, lastWork) {
  if (year <= lastWork) return "Earning";
  const a = ageIn(year);
  if (a != null) return a < 75 ? "Retirement" : a < 85 ? "Late Retirement" : "Later years";
  const k = year - lastWork;
  return k <= 20 ? "Retirement" : k <= 31 ? "Late Retirement" : "Later years";
}
const isLockedProjectionRow = (r) => r && (r.locked === true || r.locked === "true" || r.locked === "TRUE" || r.locked === 1);

/* -------- Tax: India, FY 2026-27 rules (Budget 2026 kept them unchanged) -------- */
// Long-term capital gains: 12.5% (+4% cess). Listed equity and equity funds get the first ₹1.25L of
// gains a year free. Gold, property, unlisted/business and other assets: 12.5% on the whole gain.
// Interest, pension and other income: slab rates (new regime), no tax up to ₹12L (Section 87A rebate).
// NPS: 60% of the corpus can be taken tax-free; a bigger lump sum is taxed at slab rates.
const TAX_RULES = {
  ltcg: 0.125, equityExempt: 125000, cess: 0.04, rebateUpTo: 1200000, npsTaxFree: 0.6,
  bands: [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]]
};
const WITHDRAW_ORDERS = ["proportional", "fd_first", "equity_first", "tax_smart", "buckets"];
function taxSettings() {
  const A = appData.assumptions || {};
  return {
    on: A.tax_on !== false,
    indexed: A.tax_slabs_indexed !== false,
    workRate: hasValue(A.tax_work_rate) ? Math.max(0, Math.min(45, Number(A.tax_work_rate))) / 100 : 0.3,
    order: WITHDRAW_ORDERS.includes(A.withdraw_order) ? A.withdraw_order : "proportional",
    inflation: (Number(A.inflation_pct) || 6) / 100,
    byOwner: A.tax_by_owner === true,                     // each person (Self, spouse, HUF, parents…) is taxed separately
    harvest: A.tax_harvest === true,                      // book tax-free equity gains every year (sell and buy back)
    buckets: {                                            // the "Buckets" order: Cash, Steady, Growth
      cash: hasValue(A.bucket_cash_years) ? Math.max(0, Math.min(10, Number(A.bucket_cash_years))) : 2,
      steady: hasValue(A.bucket_steady_years) ? Math.max(0, Math.min(20, Number(A.bucket_steady_years))) : 5,
      glide: hasValue(A.bucket_glide_years) ? Math.max(0, Math.min(15, Number(A.bucket_glide_years))) : 5,
      drop: hasValue(A.bucket_bad_drop) ? Math.max(0, Math.min(50, Number(A.bucket_bad_drop))) : 10
    }
  };
}
// Who pays tax on what when each person is taxed separately: holdings' owners map to your family list
// (Family & cover). You, and anyone not marked "Separate taxpayer" (a minor child), count as "self"; an owner
// who isn't in your family list is their own taxpayer.
function taxOwnerModel(byOwner) {
  const fam = appData.family || [];
  const norm = (x) => String(x == null ? "" : x).trim().toLowerCase();
  const me = fam.find(m => m.relation === "self");
  const selfNames = new Set(["", "self", "me", "myself", "you"].concat(me && me.name ? [norm(me.name)] : []));
  const yes = (v) => v === true || v === "true" || v === "yes";
  const memberOf = (k) => (String(k).startsWith("m:") ? fam.find(x => "m:" + x.id === k) || null : null);
  const keyOf = (name) => {
    if (!byOwner) return "self";
    const n = norm(name);
    if (selfNames.has(n)) return "self";
    const m = fam.find(x => norm(x.name) === n);
    if (m) return m.relation === "self" || !yes(m.taxpayer) ? "self" : "m:" + m.id;
    return "o:" + n;
  };
  return {
    keyOf,
    isEarner: (k) => k === "self" || !!(memberOf(k) && yes(memberOf(k).earns)),
    isHuf: (k) => { const m = memberOf(k); return m ? m.relation === "huf" : /\bhuf\b/.test(String(k)); },
    label: (k) => (k === "self" ? (me && me.name ? me.name : "You") : memberOf(k) ? memberOf(k).name : String(k).replace(/^o:/, ""))
  };
}
// Tax on income taxed at slab rates (new regime), after the Section 87A rebate, with 4% cess.
// idx > 1 raises every limit (for "limits rise with inflation").
function slabTax(taxable, idx = 1, o = null) {
  if (!(taxable > 0)) return 0;
  if (!(o && o.noRebate) && taxable <= TAX_RULES.rebateUpTo * idx) return 0;   // the 87A rebate is for individuals, not an HUF
  let tax = 0, prev = 0;
  for (const [top, rate] of TAX_RULES.bands) {
    const cap = top * idx;
    tax += Math.max(0, Math.min(taxable, cap) - prev) * rate;
    prev = cap;
    if (taxable <= cap) break;
  }
  return tax * (1 + TAX_RULES.cess);
}
const gainsTaxRate = () => TAX_RULES.ltcg * (1 + TAX_RULES.cess);
// How a bucket of money is taxed: "equity" (12.5% on gains above ₹1.25L a year), "gains" (12.5% on gains:
// gold, property, business, other), "interest" (taxed every year: FD, savings), "free" (PF/NPS), "pension"
// A holding's maturity and what it's for (Investments → ✎): maturity year, lock, new money until, tax-free at maturity, family goal
function holdingMaturesYear(h) { const m = String((h && h.expiry) || "").match(/(19|20)\d{2}/); return m ? Number(m[0]) : 0; }
function holdingRule(h) {
  if (!h) return null;
  const matures = holdingMaturesYear(h);
  const lock = matures && (h.lock === "maturity" || h.lock === "ssy") ? h.lock : "";
  const taxFree = h.tax_free === true || h.tax_free === "true" || h.tax_free === "yes";
  const goals = [...new Set(String(h.goal_id == null ? "" : h.goal_id).split(/[,;|]/).map(x => x.trim()).filter(Boolean))];
  const goal = goals[0] || "";
  const contribUntil = Number(h.contrib_until) || 0;
  if (!goal && !lock && !(taxFree && matures) && !contribUntil) return null;
  return { matures, lock, taxFree, goal, goals, contribUntil };
}
function taxKind(b) {
  const cc = b.seg && customCategoryOf(b.seg);
  if (cc) return INV_TAX_KINDS.includes(cc.tax) ? cc.tax : "interest";
  if (b.role === "property-sell" || b.role === "property-keep") return "gains";
  if (b.role === "retirement") return "free";
  if (b.role === "annuity") return "pension";
  if (!b.seg) return "interest";
  const n = b.seg.name || "";
  if (/\bequity\b/i.test(n)) return "equity";
  if (/gold|business|other investments/i.test(n)) return "gains";
  return "interest";
}
// What was paid for a bucket taxed on its gains: the holdings' "Invested" amounts (Real Estate: "Acquired cost").
// Holdings with no cost entered count as bought at today's value (no gain yet).
function startCost(b) {
  const kind = taxKind(b);
  if (kind !== "equity" && kind !== "gains") return b.bal;
  let value = 0, cost = 0;
  if (b.role === "property-sell" || b.role === "property-keep") {
    (appData.real_estate || []).filter(p => (b.role === "property-sell") === propertyForFI(p)).forEach(p => {
      const v = Number(p.current_value || 0);
      value += v;
      cost += hasValue(p.acquired_cost) && Number(p.acquired_cost) > 0 ? Number(p.acquired_cost) : v;
    });
  } else {
    const src = holdingSourceFor(b.seg);
    (src && src.rows ? src.rows : []).forEach(r => {
      const v = Number(r.current_value_lakh || 0) * 100000;
      value += v;
      cost += hasValue(r.invested_lakh) && Number(r.invested_lakh) > 0 ? Number(r.invested_lakh) * 100000 : v;
    });
  }
  return value > 0 ? b.bal * (cost / value) : b.bal;
}
// Share of the PF/NPS bucket that is NPS (60% tax-free) rather than EPF/VPF (fully tax-free), from the holdings.
// With nothing to go on, it's all treated as NPS.
function npsShare() {
  const rows = (appData.investments || []).filter(h => /^(retirement|pf|epf|vpf|nps|pf\s*\+\s*nps)$/i.test(String(h.category || "").trim()));
  const total = rows.reduce((t, h) => t + Number(h.current_value_lakh || 0), 0);
  if (total <= 0) return 1;
  const pf = rows.filter(h => { const n = (h.entity || "") + " " + (h.category || ""); return /\b(e?pf|vpf|provident)\b/i.test(n) && !/\bnps\b/i.test(n); })
    .reduce((t, h) => t + Number(h.current_value_lakh || 0), 0);
  return Math.max(0, Math.min(1, 1 - pf / total));
}
const rentShare = (s) => (/\brent/i.test(s.name || "") ? 0.7 : 1);   // rent: 30% standard deduction

// Runs your plan year by year.
//  - Each investment row grows at its own return; contributions earn half a year's return.
//  - Income and expense rows follow their own start/end years and yearly growth.
//  - PF/NPS can't be spent before the unlock year (age 60). Then part becomes money you can use
//    and part buys a pension annuity, which pays a pension every year instead of growing.
//  - Your home isn't spent; only properties you'd sell count (see sellablePropertyShare).
//  - When income doesn't cover expenses + contributions, the gap comes out of money you can use, in the
//    order you choose. If that runs out, the rest of the year's expenses is "unpaid": the plan runs short.
//  - Tax (unless switched off): selling equity, gold or property pays tax on the gain part; interest is
//    taxed every year; after you stop working, interest, pension and other income pay slab tax.
// opts.stopAfter: last year of work income and contributions (default: the years you entered)
// opts.usableTarget: start with this much money you can use (for "how much would I need?")
// opts.payOffLoans: clear loans that have no EMI row from your money at the start
// opts.randomReturn(seg, year): a return to use instead of the expected one (Monte Carlo)
// opts.honourLocks: use the year totals you locked in the projection table
// opts.noTax: ignore tax for this run
// opts.expenseScale: multiply every expense by this (for "how much less would I need to spend?")
// opts.usableTargetAt: { year, amount }: at the end of that year, the money you can use is set to amount
//   (for "how much would I need when I stop?")
function simulatePlan(opts = {}) {
  const A = appData.assumptions || {};
  const segs = appData.projection_segments || [];
  const startYear = new Date().getFullYear();
  const years = Math.max(1, Number(A.years) || 40);
  const stopAfter = opts.stopAfter == null ? null : Number(opts.stopAfter);
  const inv = segs.filter(s => s.type === "investment");
  const incomes = segs.filter(s => s.type === "income");
  const expenses = segs.filter(s => s.type === "expense");
  const unlockYr = retirementUnlockYear();
  const annPct = annuityShare();
  const rebalYr = Number(A.rebalance_year) || 0;
  const share = sellablePropertyShare();
  const defaultRet = (Number(A.return_pct) || 8) / 100;
  const TX = taxSettings();
  const taxOn = TX.on && !opts.noTax;
  const lastWork = lastWorkYear(stopAfter);
  const expScale = opts.expenseScale == null ? 1 : Math.max(0, Number(opts.expenseScale));
  // opts.keepIncome: work-income rows that carry on after stopAfter (someone else's job); opts.extraCash: a payout now (life-cover check)
  const keepInc = opts.keepIncome ? new Set(opts.keepIncome.map(String)) : null;

  const buckets = [];
  inv.forEach(s => {
    const bal = Number(s.current_balance || 0), role = segRole(s);
    if (role === "property") {
      buckets.push({ seg: s, role: "property-sell", part: share, bal: bal * share });
      buckets.push({ seg: s, role: "property-keep", part: 1 - share, bal: bal * (1 - share) });
    } else buckets.push({ seg: s, role, part: 1, bal });
  });
  buckets.forEach(b => { b.kind = taxKind(b); b.cost = taxOn ? startCost(b) : b.bal; b.stable = b.role === "liquid" && !!b.seg && mcVolatilityFor(b.seg) <= 0.05; });
  const extra = (role, name, ret) => {
    const b = { seg: null, name, role, part: 1, bal: 0, cost: 0, ret };
    b.kind = taxKind(b);
    buckets.push(b);
    return b;
  };
  const addTo = (b, amt) => { b.bal += amt; b.cost += amt; };
  if (Number(opts.extraCash) > 0) addTo(extra("liquid", "Insurance payout", defaultRet), Number(opts.extraCash));
  // Holdings that mature, are locked, are tax-free at maturity, stop new money, or are set aside for a family goal
  // get their own bucket: it pays its goal first, isn't spent on anything else while locked or set aside, and becomes
  // money you can use when it matures (no goal) or once its goal is paid.
  const OWN = taxOwnerModel(taxOn && TX.byOwner);
  const goalSegs = new Map(expenses.filter(x => x.contrib_source === "goals").map(x => [String(x.id).replace(/^goal-/, ""), x]));
  const goalLastYear = (x) => { const sy = Number(x.start_year) || 0, ey = Number(x.end_year) || sy, ev = Number(x.every_years) || 0; return ev > 0 ? sy + Math.floor((ey - sy) / ev) * ev : sy; };
  const held = [];
  if (!opts.noHoldingRules && (appData.investments || []).some(h => h.goal_id || h.lock || h.tax_free || h.contrib_until)) buckets.slice().forEach(pb => {
    if (!pb.seg || !["liquid", "locked", "retirement"].includes(pb.role)) return;
    const src = typeof holdingSourceFor === "function" ? holdingSourceFor(pb.seg) : null;
    if (!src || src.tab !== "investments" || !(src.rows || []).length) return;
    const cOf = (h) => (hasValue(h.annual_contribution_lakh) ? Number(h.annual_contribution_lakh) * 100000 : 0);
    const base = Math.max(contribAtYear(pb.seg, startYear) || 0, src.rows.reduce((t, h) => t + cOf(h), 0));
    src.rows.forEach(h => {
      const rule = holdingRule(h);
      if (!rule) return;
      const v = Number(h.current_value_lakh || 0) * 100000, share = base > 0 ? Math.min(1, cOf(h) / base) : 0;
      if (!(v > 0) && !(share > 0)) return;
      const gainsKind = pb.kind === "equity" || pb.kind === "gains";
      const cost = taxOn && gainsKind ? (hasValue(h.invested_lakh) && Number(h.invested_lakh) > 0 ? Number(h.invested_lakh) * 100000 : v) : v;
      const goalList = rule.goals.map(id => goalSegs.get(id)).filter(Boolean);
      const goalSeg = goalList[0] || null;
      const b = { seg: null, name: h.entity || "Holding", role: goalSeg || rule.lock ? "held" : "liquid", part: 1, bal: v, cost: Math.max(0, cost), goalList,
        ret: hasValue(h.return_pct) ? Number(h.return_pct) / 100 : null, retFrom: hasValue(h.return_pct) ? null : pb, hold: h, parentB: pb, share,
        maturity: rule.matures, lock: rule.lock, contribUntil: rule.contribUntil, taxFree: rule.taxFree, goalSeg, goalLast: goalList.reduce((m, g) => Math.max(m, goalLastYear(g)), 0),
        kind: rule.taxFree && rule.lock ? "free" : pb.kind, stable: false, owner: OWN.keyOf(h.owner) };
      if (b.kind === "interest" || b.kind === "free") b.cost = b.bal;
      pb.bal = Math.max(0, pb.bal - v);
      pb.cost = Math.max(0, pb.cost - (gainsKind ? Math.min(cost, pb.cost) : v));
      pb.carved = Math.min(1, (pb.carved || 0) + share);
      buckets.push(b); held.push(b);
    });
  });
  // Tax each person separately: split each category by its holdings' owners, so each one gets their own
  // ₹1.25L of tax-free equity gains and their own slab on interest. Plan-only contributions count as yours.
  if (taxOn && TX.byOwner) buckets.slice().forEach(pb => {
    if (!pb.seg || (pb.role !== "liquid" && pb.role !== "locked")) return;
    const src = typeof holdingSourceFor === "function" ? holdingSourceFor(pb.seg) : null;
    if (!src || src.tab !== "investments" || !(src.rows || []).length) return;
    const cOf = (h) => (hasValue(h.annual_contribution_lakh) ? Number(h.annual_contribution_lakh) * 100000 : 0);
    const val = {}, con = {};
    src.rows.forEach(h => {
      if (held.some(b => b.hold === h)) return;
      const k = OWN.keyOf(h.owner);
      val[k] = (val[k] || 0) + Number(h.current_value_lakh || 0) * 100000; con[k] = (con[k] || 0) + cOf(h);
    });
    const base = Math.max(contribAtYear(pb.seg, startYear) || 0, src.rows.reduce((t, h) => t + cOf(h), 0));
    const R = base * (1 - (pb.carved || 0)), planOnly = Math.max(0, R - Object.values(con).reduce((t, v) => t + v, 0));
    if (planOnly > 0.5) { con.self = (con.self || 0) + planOnly; if (!("self" in val)) val.self = 0; }
    const keys = Object.keys(val);
    if (keys.length <= 1) { pb.owner = keys[0] || "self"; return; }
    const vt = keys.reduce((t, k) => t + val[k], 0), ct = keys.reduce((t, k) => t + (con[k] || 0), 0);
    const main = keys.includes("self") ? "self" : keys.slice().sort((a, b) => val[b] - val[a])[0];
    const bal = pb.bal, cost = pb.cost;
    keys.forEach(k => {
      const b = k === main ? pb : Object.assign({}, pb);
      b.owner = k; b.bal = bal * (vt > 0 ? val[k] / vt : (k === main ? 1 : 0)); b.cost = cost * (vt > 0 ? val[k] / vt : (k === main ? 1 : 0));
      b.cshare = ct > 0 ? (con[k] || 0) / ct : (k === main ? 1 : 0);
      if (k !== main) buckets.push(b);
    });
  });
  const ownerOf = (b) => b.owner || "self";
  // opts.trackDraws: also record, each year, how much is sold from each category (for "After FI: how to pull")
  const track = !!opts.trackDraws;
  const labelOf = (b) => {
    if (!b.seg) return b.name || "Money";
    if (b.role === "property-sell") return "Property you'd sell";
    const c = typeof categoryForSegment === "function" ? categoryForSegment(b.seg) : null;
    return (c && c.name) || b.seg.name || "Money";
  };
  const keyOf = (b) => (b.seg ? "seg:" + b.seg.id + (b.role === "property-sell" ? ":sell" : "") : "x:" + (b.name || "money"));
  const usableRole = (r) => r === "liquid" || r === "property-sell";
  const usable = () => buckets.filter(b => usableRole(b.role));
  const usableTotal = () => usable().reduce((s, b) => s + b.bal, 0);
  const sumRole = (r) => buckets.filter(b => b.role === r).reduce((s, b) => s + b.bal, 0);
  const liquidNamedAll = (re) => buckets.filter(b => b.seg && b.role === "liquid" && !customCategoryOf(b.seg) && re.test(b.seg.name || ""));
  const liquidNamed = (re) => { const all = liquidNamedAll(re); return all.find(b => ownerOf(b) === "self") || all[0]; };
  const equityB = liquidNamed(/\bequity\b/i);
  let fdB = liquidNamed(/\bfd\b|fixed\s*income/i);
  const savingsB = liquidNamed(SAVINGS_SEG_PATTERN) || fdB || buckets.find(b => b.role === "liquid") || null;
  let annuityB = buckets.find(b => b.role === "annuity") || null;
  const annuityRate = (b) => (b.seg ? (hasValue(b.seg.return_pct) ? Number(b.seg.return_pct) : 6) / 100 : b.ret);

  // Money you can use at the start: a different amount if asked, minus loans with no EMI row
  const startUsable = usableTotal();
  if (opts.usableTarget != null || opts.payOffLoans) {
    let target = opts.usableTarget != null ? Number(opts.usableTarget) : startUsable;
    if (opts.payOffLoans) target -= loansWithoutEmiRow();
    target = Math.max(0, target);
    const now = usableTotal();
    if (now > 0) usable().forEach(b => { const k = target / now; b.bal *= k; b.cost *= k; });
    else if (target > 0) addTo(extra("liquid", "Money", defaultRet), target);
  }

  // Which money is spent first; within a group, in proportion to what's there
  const spendGroups = () => {
    const u = usable().filter(b => b.bal > 0);
    const fixedish = (b) => b.kind === "interest" || b.kind === "free";
    if (TX.order === "fd_first") return [u.filter(fixedish), u.filter(b => b.kind === "gains"), u.filter(b => b.kind === "equity")];
    if (TX.order === "equity_first") return [u.filter(b => b.kind === "equity"), u.filter(b => b.kind === "gains"), u.filter(fixedish)];
    return [u];
  };
  const gainFrac = (b) => (b.bal > 0 ? Math.max(0, (b.bal - b.cost) / b.bal) : 0);
  const isCashB = (b) => !!b.isCash || !!(b.seg && !customCategoryOf(b.seg) && SAVINGS_SEG_PATTERN.test(b.seg.name || ""));
  const fixedKind = (b) => b.kind === "interest" || b.kind === "free";
  // Tax-smart: each person's tax-free equity gains first, then FD-type money, then gold-type (smallest gains first),
  // then the rest of equity (smallest gains first)
  const allocateTaxSmart = (W, pool, exGet) => {
    const out = new Map();
    let left = W;
    const u = pool.filter(b => b.bal > 0.5);
    const room = (b) => b.bal - (out.get(b) || 0);
    const take = (b, w) => { w = Math.min(w, room(b), left); if (w > 0) { out.set(b, (out.get(b) || 0) + w); left -= w; } };
    if (taxOn && exGet) {
      const eqs = u.filter(b => b.kind === "equity" && gainFrac(b) > 0);
      [...new Set(eqs.map(ownerOf))].forEach(o => {
        let ex = exGet(o);
        eqs.filter(b => ownerOf(b) === o).sort((a, b) => gainFrac(b) - gainFrac(a)).forEach(b => {
          if (ex <= 1 || left <= 0) return;
          const gf = gainFrac(b), w = Math.min(room(b), ex / gf);
          take(b, w); ex -= w * gf;
        });
      });
    }
    const fixed = u.filter(fixedKind), ft = fixed.reduce((t, b) => t + room(b), 0);
    if (left > 0 && ft > 0) { const amt = Math.min(left, ft); fixed.forEach(b => take(b, amt * room(b) / ft)); }
    u.filter(b => b.kind === "gains").sort((a, b) => gainFrac(a) - gainFrac(b)).forEach(b => take(b, room(b)));
    u.filter(b => b.kind === "equity").sort((a, b) => gainFrac(a) - gainFrac(b)).forEach(b => take(b, room(b)));
    u.filter(b => !fixedKind(b) && b.kind !== "gains" && b.kind !== "equity").forEach(b => take(b, room(b)));
    return out;
  };
  // Buckets: Cash (savings), Steady (FD, bonds, matured money), Growth (equity, gold)
  const tiers = () => { const u = usable().filter(b => b.bal > 0.5); return { cash: u.filter(isCashB), steady: u.filter(b => !isCashB(b) && fixedKind(b)), growth: u.filter(b => !isCashB(b) && !fixedKind(b)) }; };
  const allocate = (W, exGet) => {
    if (TX.order === "tax_smart") return allocateTaxSmart(W, usable(), exGet);
    if (TX.order === "buckets") {                         // spend Cash, then Steady; Growth only if both run out (tax-smart)
      const t = tiers(), out = new Map();
      let left = W;
      [t.cash, t.steady].forEach(g => {
        const tot = g.reduce((s2, b) => s2 + b.bal, 0);
        if (left <= 0 || tot <= 0) return;
        const amt = Math.min(left, tot);
        g.forEach(b => out.set(b, amt * b.bal / tot));
        left -= amt;
      });
      if (left > 0) allocateTaxSmart(left, t.growth, exGet).forEach((w, b) => out.set(b, (out.get(b) || 0) + w));
      return out;
    }
    const out = new Map();
    let left = W;
    spendGroups().forEach(g => {
      const tot = g.reduce((t, b) => t + b.bal, 0);
      if (left <= 0 || tot <= 0) return;
      const take = Math.min(left, tot);
      g.forEach(b => out.set(b, take * b.bal / tot));
      left -= take;
    });
    return out;
  };
  const gainIn = (b, amt) => (b.bal > 0 ? amt * Math.max(0, (b.bal - b.cost) / b.bal) : 0);

  const overrides = {};
  if (opts.honourLocks) (appData.future_projections || []).forEach(r => { if (isLockedProjectionRow(r)) overrides[Number(r.year)] = r; });
  const flags = { rebalanced: false, unlocked: false };
  const BK = TX.buckets;
  let eqIdx = 1, eqPeak = 1, cashX = null;               // Buckets: equity's path so far (for "a bad year"), an extra Cash bucket if you have no savings
  const rows = [];
  let taxTotal = 0;
  for (let i = 0; i <= years; i++) {
    const year = startYear + i;
    const working = stopAfter == null || year <= stopAfter;
    const retired = year > lastWork;                       // after the last year of work income
    const idx = taxOn && TX.indexed ? Math.pow(1 + TX.inflation, i) : 1;
    const exLeft = {};                                   // each person's ₹1.25L of tax-free equity gains left this year
    const exFor = (o) => (o in exLeft ? exLeft[o] : (exLeft[o] = TAX_RULES.equityExempt * idx));
    const interestBy = {};                               // interest of people taxed at their own slab (not you)
    let incomeNW = 0;
    let income = 0, pension = 0, expense = 0, contrib = 0, drawn = 0, unpaid = 0, leftover = 0, lateContrib = 0;
    let tax = 0, gainsTax = 0, incomeTax = 0, interestEarned = 0, otherTaxable = 0, fromGoals = 0;
    const drawList = [], evs = [], goalDue = {};
    const equityGainsTax = (g, o = "self") => { const e = exFor(o); const t = Math.max(0, g - e) * gainsTaxRate(); exLeft[o] = Math.max(0, e - g); return t; };
    if (i > 0) {
      incomes.forEach(s => {
        if (!working && isWorkIncome(s) && !(keepInc && keepInc.has(String(s.id)))) return;
        const v = contribAtYear(s, year);
        income += v;
        if (!isWorkIncome(s)) incomeNW += v;
        if (taxOn && retired && !isWorkIncome(s)) otherTaxable += v * rentShare(s);
      });
      expenses.forEach(s => {
        if (s.contrib_source === "policies-after-work") {   // your own health cover, from the year after you stop working
          if (year > lastWork) expense += Number(s.annual_amount || 0) * Math.pow(1 + Number(s.yoy_growth_pct || 0) / 100, year - (Number(s.start_year) || startYear)) * expScale;
          return;
        }
        const a = contribAtYear(s, year) * expScale;
        if (s.contrib_source === "goals" && a > 0) goalDue[String(s.id).replace(/^goal-/, "")] = a;
        expense += a;
      });
      buckets.forEach(b => { if (b.role === "annuity") pension += b.bal * annuityRate(b); });
      if (taxOn && pension > 0) {
        if (retired) otherTaxable += pension;
        else { const t = pension * TX.workRate; incomeTax += t; pension -= t; }
      }
      const yearRet = {};
      const retFor = (b) => {
        if (!b.seg) return b.retFrom ? retFor(b.retFrom) : b.ret;
        if (!opts.randomReturn) return returnAtYear(b.seg, year);
        if (!(b.seg.id in yearRet)) yearRet[b.seg.id] = opts.randomReturn(b.seg, year);
        return yearRet[b.seg.id];
      };
      buckets.forEach(b => {
        const c = working && b.seg ? contribAtYear(b.seg, year) * b.part * (1 - (b.carved || 0)) * (b.cshare != null ? b.cshare : 1)
          : working && b.hold && b.share > 0 && !b.released && (!b.contribUntil || year <= b.contribUntil) && (!b.maturity || year < b.maturity)
            ? contribAtYear(b.parentB.seg, year) * b.parentB.part * b.share : 0;
        contrib += c;
        if (b.role === "annuity") { b.bal += c; return; }        // pays a pension instead of growing
        if ((b.role === "retirement" || b.role === "locked") && flags.unlocked) { lateContrib += c; b.bal = 0; return; }
        let r = retFor(b);
        if (taxOn && b.kind === "interest") {
          const earned = b.bal * r + c * r * 0.5, o = ownerOf(b);
          if (o !== "self" && !(OWN.isEarner(o) && !retired)) interestBy[o] = (interestBy[o] || 0) + Math.max(0, earned);   // their own slab
          else if (retired) interestEarned += Math.max(0, earned);
          else { incomeTax += Math.max(0, earned) * TX.workRate; r *= (1 - TX.workRate); }
        }
        b.bal = b.bal * (1 + r) + c * (1 + r * 0.5);
        b.cost += c;
        if (b.kind === "interest" || b.kind === "free") b.cost = b.bal;   // interest is taxed as it comes; PF/NPS tax-free
      });
      // Milestones: Equity → FD (a sale: gains are taxed), and PF/NPS unlock (part to spend, part to a pension annuity)
      if (rebalYr && year >= rebalYr && !flags.rebalanced) {
        if (equityB && fdB) {
          const fds = liquidNamedAll(/\bfd\b|fixed\s*income/i);
          liquidNamedAll(/\bequity\b/i).forEach(eb => {
            let moved = eb.bal;
            if (taxOn) { const t = equityGainsTax(Math.max(0, eb.bal - eb.cost), ownerOf(eb)); gainsTax += t; moved -= t; }
            const dest = fds.find(f => ownerOf(f) === ownerOf(eb)) || fdB;
            addTo(dest, moved);
            if (track && moved > 0.5) {                      // one line per year, whoever owns it
              const prev = evs.find(e => e.type === "rebalance" && e.from === labelOf(eb) && e.to === labelOf(dest));
              if (prev) prev.amount += moved; else evs.push({ type: "rebalance", amount: moved, from: labelOf(eb), to: labelOf(dest) });
            }
            eb.bal = 0; eb.cost = 0;
          });
        }
        flags.rebalanced = true;
      }
      if (unlockYr && year >= unlockYr && !flags.unlocked) {
        const ret = buckets.filter(b => b.role === "retirement");
        const total = ret.reduce((s, b) => s + b.bal, 0);
        if (total > 0) {
          const toPension = total * annPct;
          let lump = total - toPension;
          // EPF/VPF comes out tax-free; NPS up to 60% of its corpus. A bigger NPS lump sum is taxed at slab rates.
          const nps = taxOn ? npsShare() : 0;
          const taxableLump = taxOn ? Math.max(0, lump - total * (1 - nps) - total * nps * TAX_RULES.npsTaxFree) : 0;
          if (taxableLump > 0) {
            if (retired) otherTaxable += taxableLump;
            else { const t = taxableLump * TX.workRate; incomeTax += t; lump -= t; }
          }
          if (!fdB) fdB = extra("liquid", "PF/NPS after unlock", defaultRet);
          addTo(fdB, lump);
          if (toPension > 0) { if (!annuityB) annuityB = extra("annuity", "Pension annuity", 0.06); annuityB.bal += toPension; }
          if (track) evs.push({ type: "unlock", total, toPension, lump, to: labelOf(fdB), pensionRate: annuityB ? annuityRate(annuityB) : 0.06 });
          ret.forEach(b => { b.bal = 0; b.cost = 0; });
        }
        // Your own locked categories (like PPF) unlock with PF/NPS and become money you can use, all of it
        buckets.filter(b => b.role === "locked" && b.bal > 0).forEach(b => {
          let amt = b.bal;
          if (taxOn && (b.kind === "equity" || b.kind === "gains")) {
            const g = Math.max(0, b.bal - b.cost);
            const t = b.kind === "equity" ? equityGainsTax(g, ownerOf(b)) : g * gainsTaxRate();
            gainsTax += t; amt -= t;
          }
          if (!fdB) fdB = extra("liquid", "PF/NPS after unlock", defaultRet);
          addTo(fdB, amt);
          if (track) evs.push({ type: "locked", name: labelOf(b), amount: amt, to: labelOf(fdB) });
          b.bal = 0; b.cost = 0;
        });
        flags.unlocked = true;
      }
      if (lateContrib) { if (!fdB) fdB = extra("liquid", "PF/NPS after unlock", defaultRet); addTo(fdB, lateContrib); }
      if (held.length) {
        const saleTax = (b, g) => (!taxOn || g <= 0 ? 0 : b.kind === "equity" ? equityGainsTax(g, ownerOf(b)) : b.kind === "gains" ? g * gainsTaxRate() : 0);
        held.forEach(b => {
          if (b.released || !b.maturity || year < b.maturity || b.matured) return;
          b.matured = true;
          let amt = b.bal;
          if (!b.taxFree) { const t = saleTax(b, Math.max(0, b.bal - b.cost)); gainsTax += t; amt -= t; }
          if (b.goalSeg && b.goalLast >= year) {           // matured before its goal(s): kept for them, earning like an FD
            b.bal = amt; b.cost = amt; b.kind = "interest"; b.lock = ""; b.retFrom = fdB || null; b.ret = fdB ? null : defaultRet;
            if (track) evs.push({ type: "mature", name: b.name, amount: amt, to: `kept for ${b.goalList.filter(g => goalLastYear(g) >= year).map(g => g.name).join(", then ")}` });
          } else {                                          // no goal (or it's past): it becomes money you can use
            if (!fdB) fdB = extra("liquid", "Matured savings", defaultRet);
            addTo(fdB, amt);
            if (track) evs.push({ type: "mature", name: b.name, amount: amt, to: labelOf(fdB) });
            b.bal = 0; b.cost = 0; b.released = true;
          }
        });
        held.forEach(b => (b.goalSeg && !b.released ? b.goalList : []).forEach(gs => {   // its goals are paid from it first, in the order you picked
          const gid = String(gs.id).replace(/^goal-/, "");
          if (!(goalDue[gid] > 0.5) || b.bal <= 0.5) return;
          let avail = 0;
          if (!b.lock || b.matured) avail = b.bal;
          else if (b.lock === "ssy") { if (b.halfCap == null) b.halfCap = b.bal * 0.5; avail = Math.min(b.bal, b.halfCap); }   // SSY: half from 18 for education
          if (avail <= 0.5) return;
          const gf = (b.kind === "equity" || b.kind === "gains") && taxOn ? Math.max(0, (b.bal - b.cost) / b.bal) : 0;
          const per = 1 - gf * gainsTaxRate();
          const w = Math.min(avail, goalDue[gid] / (per > 0 ? per : 1));
          const t = saleTax(b, w * gf), net = w - t;
          b.cost = Math.max(0, b.cost * (1 - w / b.bal)); b.bal = Math.max(0, b.bal - w);
          if (b.lock === "ssy" && !b.matured) b.halfCap -= w;
          gainsTax += t; goalDue[gid] -= net; fromGoals += net;
          if (track) evs.push({ type: "goal", goalId: gid, name: gs.name, from: b.name, amount: net });
        }));
        held.forEach(b => {                                // all its goals are paid: what's left is yours to use
          if (b.released || !b.goalSeg || year < b.goalLast || (b.lock && !b.matured)) return;
          if (track && b.bal > 0.5) evs.push({ type: "freed", name: b.name, amount: b.bal, from: b.goalList.map(g => g.name).join(", ") });
          b.goalSeg = null; b.goalList = []; b.role = "liquid";
        });
        held.forEach(b => {                                // locked with no goal waiting: stays locked until it matures
          if (!b.released && !b.goalSeg && b.role === "held" && (!b.lock || b.matured)) b.role = "liquid";
        });
      }
      if (TX.order === "buckets") {
        // Equity's year: a bad year is a fall, or more than BK.drop% below its best so far. Then nothing is sold from Growth.
        const eqR = equityB ? retFor(equityB) : defaultRet;
        eqIdx *= 1 + eqR; eqPeak = Math.max(eqPeak, eqIdx);
        const good = eqR >= 0 && eqIdx >= eqPeak * (1 - BK.drop / 100);
        const sum = (g) => g.reduce((t2, b) => t2 + b.bal, 0);
        const steadyDest = () => fdB || (fdB = extra("liquid", "Steady money (FD/bonds)", defaultRet));
        const cashDest = () => (savingsB && isCashB(savingsB) ? savingsB : (cashX || (cashX = Object.assign(extra("liquid", "Cash", 0.04), { isCash: true }))));
        const sellGrowth = (G, growth) => {
          if (!(G > 1) || !growth.length) return 0;
          const amounts = allocateTaxSmart(G, growth, exFor);
          let t2 = 0;
          if (taxOn) {
            const eqG = {};
            amounts.forEach((w, b) => { const g = gainIn(b, w); if (b.kind === "equity") eqG[ownerOf(b)] = (eqG[ownerOf(b)] || 0) + g; else if (b.kind === "gains") t2 += g * gainsTaxRate(); });
            Object.keys(eqG).forEach(o => { t2 += equityGainsTax(eqG[o], o); });
          }
          let sold = 0;
          amounts.forEach((w, b) => { const f = b.bal > 0 ? Math.min(1, w / b.bal) : 0; b.cost = Math.max(0, b.cost * (1 - f)); b.bal = Math.max(0, b.bal - w); sold += w; });
          gainsTax += t2;
          return Math.max(0, sold - t2);
        };
        const t = tiers();
        const needNow = Math.max(0, expense - incomeNW - pension - fromGoals);
        const cap = 0.5 * usableTotal();                 // Cash + Steady never more than half your money: the rest keeps growing
        if (!retired) {                                   // before you stop: fill Steady over your last few working years
          const left = lastWork - year + 1;
          if (BK.glide > 0 && left >= 1 && left <= BK.glide && good) {
            const target = Math.min(cap, (BK.cash + BK.steady) * needNow * Math.pow(1 + TX.inflation, left));
            const net = sellGrowth(Math.max(0, (target - sum(t.cash) - sum(t.steady)) / left), t.growth);
            if (net > 1) { addTo(steadyDest(), net); if (track) evs.push({ type: "glide", amount: net, to: labelOf(fdB) }); }
          }
        } else {
          const cashT = Math.min(cap, BK.cash * needNow), steadyT = Math.max(0, Math.min(cap - cashT, BK.steady * needNow));
          const gap = Math.max(0, cashT - sum(t.cash)) + Math.max(0, steadyT - sum(t.steady));
          if (good) {
            const net = sellGrowth(gap, t.growth);
            if (net > 1) { addTo(steadyDest(), net); if (track) evs.push({ type: "refill", amount: net, to: labelOf(fdB) }); }
          } else if (track && gap > 1) evs.push({ type: "badyear", amount: gap, drop: Math.round((1 - eqIdx / eqPeak) * 100) });
          const t2 = tiers(), st = t2.steady, stTot = sum(st), move = Math.min(stTot, Math.max(0, cashT - sum(t2.cash)));
          if (move > 1) {                                 // Steady tops up Cash (no tax: it's FD-type money)
            st.forEach(b => { const w = move * b.bal / stTot; const f = Math.min(1, w / b.bal); b.cost = Math.max(0, b.cost * (1 - f)); b.bal -= w; });
            addTo(cashDest(), move);
            if (track) evs.push({ type: "tocash", amount: move, to: labelOf(cashDest()) });
          }
        }
      }
      // After you stop working: slab tax on interest, pension and other income, paid from this year's cash
      let slab = 0;
      if (taxOn && retired) { slab = slabTax(interestEarned + otherTaxable, idx); incomeTax += slab; }
      if (taxOn) Object.keys(interestBy).forEach(o => {   // each other person's interest, at their own slab (an HUF gets no rebate)
        const t2 = slabTax(interestBy[o], idx, OWN.isHuf(o) ? { noRebate: true } : null);
        slab += t2; incomeTax += t2;
      });
      // Cash flow for the year
      const net = income + pension + fromGoals - expense - contrib - slab;
      if (net < 0) {
        const need = -net, have = usableTotal();
        const taxOf = (amounts) => {
          if (!taxOn) return 0;
          const eq = {};
          let other = 0;
          amounts.forEach((w, b) => { if (b.kind === "equity") eq[ownerOf(b)] = (eq[ownerOf(b)] || 0) + gainIn(b, w); else if (b.kind === "gains") other += gainIn(b, w); });
          let tt = other;
          Object.keys(eq).forEach(o => { tt += Math.max(0, eq[o] - exFor(o)); });
          return tt * gainsTaxRate();
        };
        // Sell enough to pay the expenses and the tax on the gains sold
        let W = Math.min(need, have);
        if (taxOn) for (let k = 0; k < 12; k++) { const next = Math.min(have, need + taxOf(allocate(W, exFor))); if (Math.abs(next - W) < 1) { W = next; break; } W = next; }
        const amounts = allocate(W, exFor);
        const t = taxOf(amounts);
        if (track) {
          const eqG = {};
          amounts.forEach((w, b) => { if (b.kind === "equity") eqG[ownerOf(b)] = (eqG[ownerOf(b)] || 0) + gainIn(b, w); });
          const eqTax = (o) => (taxOn ? Math.max(0, (eqG[o] || 0) - exFor(o)) * gainsTaxRate() : 0);
          amounts.forEach((w, b) => {
            if (!(w > 0.5)) return;
            const g = gainIn(b, w), o = ownerOf(b);
            const tx = !taxOn ? 0 : b.kind === "equity" ? (eqG[o] > 0 ? eqTax(o) * g / eqG[o] : 0) : b.kind === "gains" ? g * gainsTaxRate() : 0;
            drawList.push({ key: keyOf(b), name: labelOf(b), kind: b.kind, amount: w, gain: g, tax: tx, before: b.bal });
          });
        }
        if (taxOn) { const eq = {}; amounts.forEach((w, b) => { if (b.kind === "equity") eq[ownerOf(b)] = (eq[ownerOf(b)] || 0) + gainIn(b, w); }); Object.keys(eq).forEach(o => { exLeft[o] = Math.max(0, exFor(o) - eq[o]); }); }
        amounts.forEach((w, b) => { const f = b.bal > 0 ? Math.min(1, w / b.bal) : 0; b.cost = Math.max(0, b.cost * (1 - f)); b.bal = Math.max(0, b.bal - w); });
        gainsTax += t;
        drawn = W;
        unpaid = need - (W - t) > 100 ? need - (W - t) : 0;
      } else if (net > 0 && A.leftover === "savings" && savingsB) {
        addTo(savingsB, net);
        leftover = net;
      }
      if (taxOn && TX.harvest) {                           // sell and buy back up to each person's tax-free ₹1.25L of equity gains
        const eqs = buckets.filter(b => b.kind === "equity" && b.bal > b.cost + 1 && (usableRole(b.role) || b.role === "held"));
        [...new Set(eqs.map(ownerOf))].forEach(o => {
          const mine = eqs.filter(b => ownerOf(b) === o), g = mine.reduce((t2, b) => t2 + (b.bal - b.cost), 0), book = Math.min(g, exFor(o));
          if (book <= 1) return;
          mine.forEach(b => { b.cost += book * (b.bal - b.cost) / g; });
          exLeft[o] = exFor(o) - book;
          if (track) evs.push({ type: "harvest", owner: OWN.label(o), amount: book });
        });
      }
    }
    tax = gainsTax + incomeTax;
    taxTotal += tax;
    if (opts.usableTargetAt && year === Number(opts.usableTargetAt.year)) {
      const target = Math.max(0, Number(opts.usableTargetAt.amount) || 0), now = usableTotal();
      if (now > 0) usable().forEach(b => { const k = target / now; b.bal *= k; b.cost *= k; });
      else if (target > 0) addTo(extra("liquid", "Money", defaultRet), target);
    }
    let total = buckets.reduce((s, b) => s + b.bal, 0);
    const ov = overrides[year];
    if (ov && hasValue(ov.total_assets_lakh)) {
      const target = Number(ov.total_assets_lakh) * 100000;
      if (total > 0) buckets.forEach(b => { b.bal *= target / total; b.cost *= target / total; });
      total = target;
    }
    const use = usableTotal();
    rows.push({
      year, age: ageIn(year), working, retired, income: income + pension, pension, expense, contrib, drawn, unpaid, leftover, fromGoals,
      total, usable: use, locked: total - use, tax, gainsTax, incomeTax, taxTotal,
      retirement: sumRole("retirement"), annuity: sumRole("annuity"), propertyKeep: sumRole("property-keep"),
      stable: buckets.filter(b => b.stable).reduce((t, b) => t + b.bal, 0),
      override: ov || null, startUsable
    });
    if (track) {
      const r = rows[rows.length - 1];
      r.draws = drawList; r.events = evs;
      r.balances = usable().filter(b => b.bal > 0.5).map(b => ({ key: keyOf(b), name: labelOf(b), kind: b.kind, bal: b.bal }));
    }
  }
  return rows;
}

function computeProjection() {
  const sim = simulatePlan({ honourLocks: true });
  const lastWork = lastWorkYear();
  const L = (v) => +(v / 100000).toFixed(2);
  return sim.map((r, i) => ({
    id: i + 1,
    year: r.year,
    age: r.age == null ? "" : r.age,
    phase: phaseFor(r.year, lastWork),
    total_assets_lakh: L(r.total),
    usable_lakh: L(r.usable),
    annual_expense_lakh: L(r.expense),
    annual_income_lakh: L(r.income),
    pension_lakh: L(r.pension),
    annual_investment_contrib_lakh: L(r.contrib),
    short_lakh: L(r.unpaid),
    tax_lakh: L(r.tax),
    net_change_lakh: i === 0 ? 0 : L(r.total - sim[i - 1].total),
    locked: r.override ? true : false,
    notes: r.override ? (r.override.notes || "") : ""
  }));
}

// Financial independence, worked out from the plan above
// The rule of thumb: take out this % a year, so you need 100 ÷ % years of expenses (4% = 25×). Your setting, default 4%.
function fiWithdrawalPct() {
  const v = Number((appData.assumptions || {}).fi_withdrawal_pct);
  return v >= 1 && v <= 20 ? v : 4;
}
const fmtMultiple = (m) => (+Number(m).toFixed(1)) + "×";
const fmtPctShort = (p) => (+Number(p).toFixed(2)) + "%";
function fiAnalysis() {
  const A = appData.assumptions || {};
  const start = new Date().getFullYear();
  const end = start + Math.max(1, Number(A.years) || 40);
  const shortOf = (rows) => rows.find(r => r.unpaid > 0) || null;
  const plan = simulatePlan({ payOffLoans: true });
  const planShort = shortOf(plan);
  const lastWork = Math.min(lastWorkYear(), end);
  // The earliest year you could stop working (work income and contributions end) and never run short.
  // Working through the plan's last year isn't independence, so stop before it.
  let stopAfter = null;
  for (let w = start; w <= Math.min(lastWork, end - 1); w++) {
    if (!shortOf(simulatePlan({ payOffLoans: true, stopAfter: w }))) { stopAfter = w; break; }
  }
  // How much money you can use you'd need today to stop now
  const usableNow = plan[0].startUsable;
  const okWith = (T) => !shortOf(simulatePlan({ payOffLoans: true, stopAfter: start, usableTarget: T }));
  let fiNumber = null;
  if (okWith(0)) fiNumber = 0;
  else {
    let hi = Math.max(usableNow, 1e6);
    while (!okWith(hi) && hi < 1e12) hi *= 2;
    if (hi < 1e12) {
      let lo = 0;
      for (let k = 0; k < 50 && hi - lo > 1000; k++) { const mid = (lo + hi) / 2; if (okWith(mid)) hi = mid; else lo = mid; }
      fiNumber = Math.ceil(hi / 1000) * 1000;
    }
  }
  const segs = appData.projection_segments || [];
  const expenseNow = segs.filter(s => s.type === "expense").reduce((s, r) => s + effectiveAnnual(r), 0);
  const tx = taxSettings();
  const stopRows = stopAfter != null ? simulatePlan({ payOffLoans: true, stopAfter }) : null;
  const firstFree = stopRows ? stopRows.find(r => r.year === stopAfter + 1) : null;
  // FI number then: the money you can use you'd need at the end of your last working year (when you reach FI)
  // to never run short, next to what the plan says you'd have by then
  let fiThen = null;
  if (stopAfter != null) {
    const atStop = stopRows.find(r => r.year === stopAfter);
    const have = atStop ? atStop.usable : usableNow;
    const okThen = (T) => !shortOf(simulatePlan({ payOffLoans: true, stopAfter, usableTargetAt: { year: stopAfter, amount: T } }));
    let needed;
    if (stopAfter === start) needed = fiNumber;
    else if (okThen(0)) needed = 0;
    else {
      let lo = 0, hi = Math.max(have, 1e6);
      while (!okThen(hi) && hi < 1e12) hi *= 2;
      for (let k = 0; k < 50 && hi - lo > 1000; k++) { const mid = (lo + hi) / 2; if (okThen(mid)) hi = mid; else lo = mid; }
      needed = Math.ceil(hi / 1000) * 1000;
    }
    const infl = (Number(A.inflation_pct) || 6) / 100;
    fiThen = { year: stopAfter, fiYear: stopAfter + 1, needed, have, neededToday: needed / Math.pow(1 + infl, stopAfter - start) };
  }
  return {
    start, end, plan, planShort, lastWork, stopAfter, fiNumber, usableNow, tax: tx, fiThen,
    taxPlanTotal: plan[plan.length - 1].taxTotal, taxFirstFreeYear: firstFree ? firstFree.tax : null,
    coverage: fiNumber > 0 ? usableNow / fiNumber * 100 : (fiNumber === 0 ? 100 : 0),
    ruleOfThumb: expenseNow * 100 / fiWithdrawalPct(), expenseNow, withdrawalPct: fiWithdrawalPct(), multiple: 100 / fiWithdrawalPct(),
    unlockYear: retirementUnlockYear(), annuityPct: annuityShare() * 100,
    propertyShare: sellablePropertyShare(), loansCleared: loansWithoutEmiRow()
  };
}

// Tries a change to your plan without keeping it: runs fn with the change, then puts everything back.
function withPlanChanges(change, fn) {
  const keepA = appData.assumptions, keepS = appData.projection_segments;
  try {
    if (change.assumptions) appData.assumptions = Object.assign({}, keepA, change.assumptions);
    if (change.segments) appData.projection_segments = change.segments(keepS || []);
    return fn();
  } finally {
    appData.assumptions = keepA;
    appData.projection_segments = keepS;
  }
}
// The earliest year you could stop working and never run short (the same test as fiAnalysis), or null
function earliestStopYear(simOpts = {}) {
  const A = appData.assumptions || {};
  const start = new Date().getFullYear();
  const end = start + Math.max(1, Number(A.years) || 40);
  const last = Math.min(lastWorkYear(), end - 1);
  const ok = (w) => !simulatePlan(Object.assign({ payOffLoans: true, stopAfter: w }, simOpts)).some(r => r.unpaid > 0);
  if (last < start || !ok(last)) return null;
  for (let w = start; w < last; w++) if (ok(w)) return w;
  return last;
}
// When there's no FI year: why, what's behind it, and single changes that would give you one.
// Every change listed was tried on your plan; "apply" is what the "Use this" button saves.
function fiFixes(fi) {
  const A = appData.assumptions || {};
  const segs = appData.projection_segments || [];
  const start = fi.start, end = fi.end;
  const tryStop = Math.max(start, Math.min(fi.lastWork, end - 1));
  const short = simulatePlan({ payOffLoans: true, stopAfter: tryStop }).find(r => r.unpaid > 0) || null;
  const okAtStop = (simOpts = {}) => !simulatePlan(Object.assign({ payOffLoans: true, stopAfter: tryStop }, simOpts)).some(r => r.unpaid > 0);
  const work = segs.filter(s => s.type === "income" && isWorkIncome(s) && effectiveAnnual(s) > 0);
  const tx = fi.tax || taxSettings();
  const infl = Number(A.inflation_pct) || 6;
  const ageP = (y) => (ageIn(y) == null ? "" : ` (age ${ageIn(y)})`);
  const drivers = [], fixes = [];
  const tryFix = (text, change, extra = {}) => {
    const y = withPlanChanges(change, () => earliestStopYear(extra.simOpts));
    if (y != null) fixes.push({ text, year: y + 1, apply: extra.apply || null, hint: extra.hint || "" });
    return y;
  };

  // What's behind it
  if (tx.on) {
    const y = withPlanChanges({ assumptions: { tax_on: false } }, () => earliestStopYear());
    drivers.push(`Tax comes to ${fmtINR(fi.taxPlanTotal || 0)} over your plan.` + (y != null ? ` Without tax you'd be financially independent in ${y + 1}, so tax is what tips it over.` : ""));
  }
  const rebalYr = Number(A.rebalance_year) || 0;
  const liquidSeg = (re) => segs.find(s => s.type === "investment" && segRole(s) === "liquid" && !customCategoryOf(s) && re.test(s.name || ""));
  const eqSeg = liquidSeg(/\bequity\b/i), fdSeg = liquidSeg(/\bfd\b|fixed\s*income/i);
  const moves = rebalYr > start && rebalYr < end && eqSeg && fdSeg && (Number(eqSeg.current_balance) > 0 || effectiveAnnual(eqSeg) > 0);
  if (moves) {
    const fdRet = Number(fdSeg.return_pct || 0);
    if (fdRet - infl < 2) drivers.push(`From ${rebalYr}${ageP(rebalYr)} all your equity moves to FD, which earns ${fdRet}% a year while prices rise ${infl}%. After that your money grows ${fdRet <= infl ? "more slowly than" : "only a little faster than"} your expenses.`);
  }

  // Single changes that would fix it, settings first (they get a "Use this" button)
  const surplus = fi.plan.find((r, i) => i > 0 && r.working && r.income - r.expense - r.contrib > 0);
  if (A.leftover !== "savings" && surplus) {
    tryFix(`Save the income left over before you stop (${fmtINR(surplus.income - surplus.expense - surplus.contrib)} in ${surplus.year}) instead of treating it as spent`,
      { assumptions: { leftover: "savings" } }, { apply: { leftover: "savings" } });
  }
  const ORDER_TEXT = { fd_first: "Spend FD & savings first, so your equity keeps growing for longer", proportional: "Spend a bit of everything, in proportion", equity_first: "Spend equity first",
    tax_smart: "Spend tax-smart: each person's tax-free gains first, then FD, then gold, then equity", buckets: "Use buckets: 2 years in cash, 5 in FD/bonds, refill from equity only after good years" };
  for (const o of ["fd_first", "proportional", "equity_first", "tax_smart", "buckets"]) {
    if (o !== tx.order && tryFix(ORDER_TEXT[o], { assumptions: { withdraw_order: o } }, { apply: { withdraw_order: o } }) != null) break;
  }
  if (moves) {
    let later = null;
    for (let y = rebalYr + 1; y < end && later == null; y++) {
      if (withPlanChanges({ assumptions: { rebalance_year: y } }, () => okAtStop())) later = y;
    }
    if (later != null) tryFix(`Move equity to FD in ${later}${ageP(later)} instead of ${rebalYr}`, { assumptions: { rebalance_year: later } }, { apply: { rebalance_year: later } });
  }
  const kept = (appData.real_estate || []).filter(p => !propertyForFI(p) && Number(p.current_value) > 0);
  if (kept.length) {
    const use = Object.assign({}, A.fi_property_use || {});
    kept.forEach(p => { use[String(p.id)] = true; });
    tryFix(`Count ${kept.map(p => p.property || "your property").join(", ")} as property you'd sell`, { assumptions: { fi_property_use: use } }, { apply: { fi_property_use: use } });
  }
  const by = birthYear(), endAge = ageIn(end);
  if (by && endAge != null) {
    for (const age of [95, 90, 85]) {
      if (age >= endAge || by + age <= tryStop + 1) continue;
      const yrs = by + age - start;
      if (tryFix(`Plan until age ${age} (${by + age}) instead of ${endAge}`, { assumptions: { years: yrs } }, { apply: { years: yrs } }) != null) break;
    }
  } else {
    const cur = Math.max(1, Number(A.years) || 40);
    for (const cut of [5, 10]) {
      const yrs = cur - cut;
      if (start + yrs <= tryStop + 1) break;
      if (tryFix(`Plan for ${yrs} years (until ${start + yrs}) instead of ${cur}`, { assumptions: { years: yrs } }, { apply: { years: yrs } }) != null) break;
    }
  }
  // Changes you make on the Future tab
  if (fi.expenseNow > 0 && okAtStop({ expenseScale: 0.5 })) {
    let lo = 0.5, hi = 1;                                   // spending lo× works, hi× doesn't
    for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (okAtStop({ expenseScale: m })) lo = m; else hi = m; }
    const pct = Math.min(50, Math.max(1, Math.ceil((1 - lo) * 100)));
    tryFix(`Spend ${pct}% less: about ${fmtINR(fi.expenseNow * pct / 100)} a year less at today's prices`, {},
      { simOpts: { expenseScale: 1 - pct / 100 }, hint: "Choose which expenses to lower on the Planned Expenses tab" });
  }
  const lw = lastWorkYear();
  if (work.length && lw < end - 1) {
    // Work income ending in your last work year moves; contributions set to run "until you stop working"
    // (Settings → Investment categories) follow it; rows made by hand on the Future tab before move too.
    const follows = (s) => { const c = categoryForSegment(s, segs); return c ? !c.noContrib && !hasValue(c.until) : (Number(s.end_year) || 0) === lw && effectiveAnnual(s) > 0; };
    const extendTo = (Y) => (list) => list.map(s => {
      const moves = (s.type === "income" && isWorkIncome(s) && (Number(s.end_year) || 0) === lw) || (s.type === "investment" && follows(s));
      return moves ? Object.assign({}, s, { end_year: Y }) : s;
    });
    const moved = segs.filter(s => (s.type === "income" && isWorkIncome(s) && (Number(s.end_year) || 0) === lw) ||
      (s.type === "investment" && !categoryForSegment(s, segs) && follows(s)));
    const incomeNames = moved.filter(s => s.type === "income").map(s => s.name || "work income");
    const sipNames = segs.filter(s => s.type === "investment" && effectiveAnnual(s) > 0 && follows(s)).map(s => s.name || "investment");
    for (let y = lw + 1; y < Math.min(end, lw + 21); y++) {
      if (withPlanChanges({ segments: extendTo(y) }, () => !simulatePlan({ payOffLoans: true, stopAfter: y }).some(r => r.unpaid > 0))) {
        fixes.push({ text: `Keep working until ${y}${ageP(y)}: ${y - lw} more year${y - lw === 1 ? "" : "s"} of ${incomeNames.join(", ")}`,
          year: y + 1, apply: null,
          applySegs: { ids: moved.map(s => String(s.id)), from: lw, to: y, names: moved.map(s => s.name || "work income") },
          hint: `Moves the end year of ${incomeNames.join(", ")} on the Income tab from ${lw} to ${y}${sipNames.length ? `; what you put into ${sipNames.join(", ")} keeps going too` : ""}` });
        break;
      }
    }
  }
  return { tryStop, short, work, drivers, fixes };
}

// The settings a "Use this" button can change: their names as you see them, and how to show a value
const FI_FIX_LABELS = {
  leftover: { name: "Money left over each year, before you stop", show: (v) => (v === "savings" ? "Add to my savings" : "Treat as spent") },
  withdraw_order: { name: "Spend first, when income falls short", show: (v) => ({ fd_first: "FD & savings first", equity_first: "Equity first", tax_smart: "Tax-smart", buckets: "Buckets (cash · steady · growth)" }[v] || "A bit of everything (in proportion)") },
  rebalance_year: { name: "Year your equity moves to FD (Future tab)", show: (v) => String(Number(v) || 2049) },
  years: { name: "Years to project (Future tab)", show: (v) => { const n = Number(v) || 40; return `${n} years, until ${new Date().getFullYear() + n}`; } },
  fi_property_use: {
    name: "Property I'd sell to pay for living",
    show: (v) => {
      const o = v || {};
      const sold = (appData.real_estate || []).filter(p => (o[String(p.id)] === true || o[String(p.id)] === false ? o[String(p.id)] : SELLABLE_PROPERTY_RE.test(p.property || "")));
      return sold.length ? sold.map(p => p.property || "Property").join(", ") : "None";
    }
  }
};
// The note under the FI card after a "Use this": what changed, from what, with Undo and Keep
function renderFIChange() {
  const el = $("#fi-change");
  if (!el) return;
  const A = appData.assumptions || {};
  const c = A.fi_last_change;
  const segs = appData.projection_segments || [];
  const current = c && (c.kind === "segments"
    ? Array.isArray(c.rows) && c.rows.length > 0 && c.rows.every(r => { const x = segs.find(s => String(s.id) === r.id); return x && Number(x.end_year) === Number(c.to); })
    : c.key && JSON.stringify(A[c.key]) === JSON.stringify(c.to));
  if (!current) { el.hidden = true; el.innerHTML = ""; return; }
  const d = c.on ? new Date(c.on + "T00:00:00") : null;
  const when = d && !isNaN(d) ? ` on ${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : "";
  el.hidden = false;
  el.innerHTML = `<span><b>You changed this from the FI card${when}:</b> ${escapeHtml(c.name)}, from “${escapeHtml(c.fromText)}” to <b>“${escapeHtml(c.toText)}”</b>.</span>
    <span class="fi-change-actions"><button type="button" class="btn btn-sm" data-fi-undo>Undo</button><button type="button" class="btn btn-sm ghost" data-fi-keep>Keep it</button></span>`;
  const clear = (undo) => {
    const next = Object.assign({}, appData.assumptions);
    if (undo && c.kind === "segments") {
      c.rows.forEach(r => { const x = (appData.projection_segments || []).find(s => String(s.id) === r.id); if (x) x.end_year = r.from; });
    } else if (undo) { if (c.had) next[c.key] = c.from; else delete next[c.key]; }
    delete next.fi_last_change;
    appData.assumptions = next;
    saveAll();
    renderAll();
    if (undo) toast(`Undone: “${c.name}” is back to “${c.fromText}”.`);
  };
  el.querySelector("[data-fi-undo]").addEventListener("click", () => clear(true));
  el.querySelector("[data-fi-keep]").addEventListener("click", () => clear(false));
}

// The "why" box on the FI card when there's no FI year
function fiWhyHtml(fi, fx) {
  const ageP = (y) => (ageIn(y) == null ? "" : ` (age ${ageIn(y)})`);
  const names = fx.work.map(s => escapeHtml(s.name || "")).join(", ");
  const runsOut = fx.short ? `the money you can use runs out in ${fx.short.year}${ageP(fx.short.year)}, leaving ${fmtINR(fx.short.unpaid)} of that year's expenses unpaid` : "";
  let why;
  if (!fx.work.length) why = `You have no work income on the Income tab, so Vault checks whether your money lasts from today${runsOut ? `: ${runsOut}` : ""}.`;
  else if (fi.lastWork >= fi.end) why = `Your work income (${names}) runs to the end of your plan, so the latest you could stop is ${fx.tryStop}${runsOut ? `, and even then ${runsOut}` : ""}.`;
  else why = `Your work income (${names}, on the Income tab) ends in ${fi.lastWork}${ageP(fi.lastWork)}.${runsOut ? ` Even if you work until then, ${runsOut}.` : ""}`;
  const drivers = fx.drivers.length ? `<ul class="fi-why-list">${fx.drivers.map(d => `<li>${escapeHtml(d)}</li>`).join("")}</ul>` : "";
  const fixes = fx.fixes.length
    ? `<div class="fi-fix-title">Any one of these would give you an FI year (each was tried on your plan):</div>
       <ul class="fi-fix-list">${fx.fixes.map((f, i) => `<li><span>${escapeHtml(f.text)}${f.hint ? `<em>${escapeHtml(f.hint)}</em>` : ""}</span><b>FI year ${f.year}${ageP(f.year)}</b>${f.apply || f.applySegs ? `<button type="button" class="btn btn-sm" data-fi-fix="${i}">Use this</button>` : "<i></i>"}</li>`).join("")}</ul>`
    : `<p class="fi-fix-none">None of the single changes Vault tries is enough on its own. Try a few together: spend less, keep working longer${fx.work.length ? ` than ${fi.lastWork}` : ""}, or count more of your property.</p>`;
  return `<b>Why there's no FI year yet.</b> ${why} Your plan runs until ${fi.end}${ageP(fi.end)}.${drivers}${fixes}`;
}

/* -------- ▶ year by year, on the Income, Planned Expenses, Investments and Real Estate tabs -------- */
let expandedSegmentId = null; // the row whose year-by-year table is open
function yearToggleBtn(s) {
  const open = String(s.id) === String(expandedSegmentId);
  return `<button type="button" class="btn-expand" data-toggle-seg="${s.id}" title="${open ? "Hide the years" : "Change amounts year by year"}" aria-expanded="${open}">${open ? "▼" : "▶"}</button>`;
}
function yearDetailRow(s, colspan) {
  return String(s.id) === String(expandedSegmentId) ? `<tr class="seg-detail-row"><td colspan="${colspan}">${renderYearDetail(s)}</td></tr>` : "";
}
// A premium from Family & cover that one of your own lines may already pay
function policyOverlapNote() {
  const o = window.VaultFamily && VaultFamily.overlaps ? VaultFamily.overlaps() : null;
  if (!o) return "";
  return `<p class="fam-flag warn policy-overlap">Counted twice? ${o.lines.map(l => `“${escapeHtml(l.name)}”`).join(", ")} may already pay ${o.pols.length === 1 ? "this premium" : "these premiums"}. <a href="#" data-goto-family>Fix it on Family &amp; cover</a></p>`;
}
// Rows made from your insurance policies (Family & cover): shown, not edited here
function isPolicySeg(s) { return /^policies/.test(String(s.contrib_source || "")); }
function isGoalSeg(s) { return String(s.contrib_source || "") === "goals"; }
function isDerivedSeg(s) { return isPolicySeg(s) || isGoalSeg(s); }
// Rows made from your policies (Family & cover) or your family goals (Goals tab): shown, not edited here
function derivedSegRow(s) {
  const after = s.contrib_source === "policies-after-work", goal = isGoalSeg(s);
  const tag = goal ? `<a href="#" class="rule-tag" data-goto-goals title="Change it on the Goals tab">from your goals</a>` : `<a href="#" class="rule-tag" data-goto-family title="Change it on the Family &amp; cover tab">from your policies</a>`;
  const every = Number(s.every_years) || 0;
  return `<tr data-seg-id="${escapeHtml(String(s.id))}" class="seg-base-row policy-seg-row${goal ? " goal-seg-row" : " pol-seg-row"}">
    <td class="name-cell policy-seg-cell"><span class="policy-seg-name">${escapeHtml(s.name || "")}</span> ${tag}<span class="policy-seg-sub">${escapeHtml(s.notes || "")}</span></td>
    <td class="num">${goal ? `<span class="muted">—</span>` : toLakh(s.monthly_amount, 3)}</td>
    <td class="num">${toLakh(s.annual_amount)}${goal ? `<span class="policy-seg-sub">in ${escapeHtml(String(s.start_year))}${every === 1 ? ", then yearly" : every > 1 ? `, then every ${every} yrs` : ""}</span>` : ""}</td>
    <td class="num">${Number(s.yoy_growth_pct || 0)}</td>
    <td class="num">${after ? "after work" : (s.start_year || "")}</td><td class="num">${s.end_year || ""}</td>
    <td class="muted small">${goal ? "From Goals" : "From Family &amp; cover"}</td><td></td></tr>`;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("[data-goto-family], [data-goto-goals]");
  if (!a) return;
  e.preventDefault();
  const nav = document.querySelector(`.nav-item[data-tab="${a.hasAttribute("data-goto-goals") ? "goals" : "family"}"]`);
  if (nav) nav.click();
});
function ownAmountsTag(s) {
  const y = new Date().getFullYear();
  const has = (appData.projection_segment_yearly || []).some(o => String(o.segment_id) === String(s.id) &&
    (isCarryRule(o) || (Number(o.year) > y && (hasValue(o.annual_amount) || hasValue(o.return_pct)))));
  return has ? ` <span class="rule-tag" title="Some years have their own amounts: click ▶">own amounts for some years</span>` : "";
}
function wireYearToggles(container, rerender) {
  container.querySelectorAll("[data-toggle-seg]").forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const id = btn.dataset.toggleSeg;
      expandedSegmentId = String(expandedSegmentId) === String(id) ? null : id;
      rerender();
    };
  });
  wireYearDetailInputs(container);
}
// Investments by category (Investments and Real Estate tabs): what the plan uses, with ▶ for single years
function renderCategoryPlan(el, list, rerender) {
  if (!el) return;
  if (!list.length) { el.innerHTML = `<p class="muted small">Nothing yet: add a holding first.</p>`; return; }
  const all = appData.projection_segments || [];
  const row = (s) => {
    const src = holdingSourceFor(s, all), cat = categoryForSegment(s, all);
    const legacy = !src && segRole(s) !== "annuity" && !/^Auto-created/.test(s.notes || "");
    const fromHoldings = s.contrib_source === "holdings";
    const until = cat && !cat.noContrib ? (hasValue(cat.until) ? String(cat.until) : `When you stop (${s.end_year || "—"})`) : String(s.end_year || "—");
    const contribTitle = src ? (fromHoldings ? `Total Annual Contrib of ${src.holdingsText}.` : `Saved plan value: none of these ${src.tab === "real-estate" ? "properties" : "holdings"} has an Annual Contrib yet.`)
      : legacy ? "Typed on the Future tab before. Move it to your holdings to change it." : "";
    const retTitle = cat ? (src && src.tab === "investments" && src.count ? `Average Return % of your ${src.holdingsText}, by value; blank ones use ${cat.name}'s default (${Number(cat.return_pct)}%) from Settings.` : `${cat.name}'s default return, from Settings.`) : "";
    return `<tr data-seg-id="${s.id}">
      <td>${yearToggleBtn(s)} <span class="seg-name">${escapeHtml(s.name || "")}</span>${ownAmountsTag(s)}${legacy ? ` <span class="muted small">(made on the Future tab before)</span>` : ""}</td>
      <td class="num">${toLakh(s.current_balance)}</td>
      <td class="num${src && !fromHoldings && effectiveAnnual(s) > 0 ? " legacy-num" : ""}" title="${escapeHtml(contribTitle)}">${toLakh(effectiveAnnual(s))}</td>
      <td class="num" title="${escapeHtml(retTitle)}">${Number(s.return_pct || 0)}</td>
      <td class="num">${Number(s.yoy_growth_pct || 0)}</td>
      <td class="num">${escapeHtml(until)}</td>
      <td class="actions">${legacy ? `<button type="button" class="btn btn-sm" data-move-seg="${s.id}" title="Make this a holding, so it's changed like the rest">Move to holdings</button> <button class="btn-mini danger" data-del-seg="${s.id}" title="Remove this row">×</button>` : (cat ? `<a class="src-link" data-jump-tab="settings" title="Default return, step-up and contribute-until">↗ Settings</a>` : "")}</td>
    </tr>${yearDetailRow(s, 7)}`;
  };
  el.innerHTML = `<div class="table-scroll"><table class="data-table seg-table cat-plan-table">
    <thead><tr><th>Category</th><th class="num">Current ₹L</th><th class="num">Yearly contribution ₹L</th><th class="num">Return %</th><th class="num">SIP step-up %</th><th class="num">Contribute until</th><th></th></tr></thead>
    <tbody>${list.map(row).join("")}</tbody></table></div>`;
  wireYearToggles(el, rerender);
  el.querySelectorAll("[data-move-seg]").forEach(btn => {
    btn.onclick = () => {
      const seg = appData.projection_segments.find(s => String(s.id) === String(btn.dataset.moveSeg));
      if (seg) moveSegmentToHoldings(seg);
    };
  });
  el.querySelectorAll("[data-del-seg]").forEach(btn => {
    btn.onclick = () => {
      if (!confirm("Remove this row and its single-year changes from your plan?")) return;
      const id = btn.dataset.delSeg;
      appData.projection_segments = appData.projection_segments.filter(s => String(s.id) !== String(id));
      appData.projection_segment_yearly = appData.projection_segment_yearly.filter(o => String(o.segment_id) !== String(id));
      saveAll();
      rerender();
    };
  });
}

// A row typed on the Future tab before becomes a holding on the Investments tab (and a category in Settings
// if it needs one), so it's changed there like everything else. Its single-year changes are kept.
function moveSegmentToHoldings(seg) {
  const name = String(seg.name || "").trim() || "Investment";
  const bal = Number(seg.current_balance || 0), contrib = effectiveAnnual(seg);
  let category, ownReturn = "";
  if (/^other investments$/i.test(name)) category = "Other";
  else if (SAVINGS_SEG_PATTERN.test(name)) category = "Savings";
  else if (builtinCategoryClash(name)) { category = holdingCategoryKey(name); ownReturn = Number(seg.return_pct) || ""; }
  else {
    const have = customCats().find(c => sameName(c.name, name));
    category = have ? have.name : name;
    if (!have) {
      const tax = /\bequity\b/i.test(name) ? "equity" : /gold|business/i.test(name) ? "gains" : "interest";
      appData.assumptions = Object.assign({}, appData.assumptions, { inv_custom_cats: customCats().concat([{
        name, return_pct: hasValue(seg.return_pct) ? Number(seg.return_pct) : 8, tax, spendable: segRole(seg) !== "retirement",
        step_up_pct: Number(seg.yoy_growth_pct) || 0,
        until: !hasValue(seg.end_year) || Number(seg.end_year) === lastWorkYear() ? "" : Number(seg.end_year)
      }]) });
    }
    seg.category = category;            // this row stays, now fed by the holding
  }
  const inv = appData.investments || (appData.investments = []);
  inv.push({
    id: nextId(inv), entity: name, term: "Long Term", category, expiry: "", invested_lakh: "",
    current_value_lakh: Math.round(bal / 1000) / 100, annual_contribution_lakh: contrib > 0 ? Math.round(contrib / 1000) / 100 : "",
    return_pct: ownReturn, realized_profit_lakh: "", owner: "", client_id: "", policy_number: "", due_date: "", notes: "Moved from the Future tab"
  });
  syncInvestmentBalancesFromHoldings(false);
  // If another row already stands for that category, this one would count twice: drop it
  if (!holdingSourceFor(seg)) {
    appData.projection_segments = appData.projection_segments.filter(s => s !== seg);
    appData.projection_segment_yearly = (appData.projection_segment_yearly || []).filter(o => String(o.segment_id) !== String(seg.id));
  }
  saveAll();
  renderAll();
  toast(`Moved ${name} to the Investments tab, in ${category === "Other" ? "Other investments" : category}. Change it there from now on.`);
}

function reprojectAndRefresh() {
  const series = computeProjection();
  appData.future_projections = series.map(r => ({
    id: r.id, year: r.year, age: r.age, phase: r.phase,
    total_assets_lakh: r.total_assets_lakh,
    annual_expense_lakh: r.annual_expense_lakh,
    annual_income_lakh: r.annual_income_lakh,
    net_change_lakh: r.net_change_lakh,
    locked: r.locked ? "true" : "",
    notes: r.notes || ""
  }));
  saveAll();
  const displaySeries = applyRealReturnAdjustment(series);
  renderProjectionTable(displaySeries);
  if (charts["chart-projection"]) {
    const ds = charts["chart-projection"].data.datasets;
    ds[0].data = displaySeries.map(r => r.total_assets_lakh);
    ds[1].data = displaySeries.map(r => r.annual_income_lakh);
    ds[2].data = displaySeries.map(r => r.annual_expense_lakh);
    charts["chart-projection"].update();
  }
  updateSegmentGroupTotals();
}

function renderYearDetail(seg) {
  const isInvest = seg.type === "investment";
  // The plan counts money coming in and going out from next year, so the table starts there
  const sy = Math.max(Number(seg.start_year) || 0, new Date().getFullYear() + 1);
  const ey = Math.min(Number(seg.end_year) || 2090, sy + 60);
  const yearList = [];
  for (let y = sy; y <= ey; y++) yearList.push(y);
  const rules = carryRules(seg.id);
  const noun = isInvest ? "contribution" : "amount";

  const rows = yearList.map(y => {
    const ov = findYearlyOverride(seg.id, y);
    const rule = carryRuleFor(seg.id, y);
    const defaultContrib = plannedAmount(seg, y);
    const defaultROI = Number(seg.return_pct || 0);
    const isOverContrib = ov && ov.annual_amount !== "" && ov.annual_amount != null && !isNaN(Number(ov.annual_amount));
    const isOverROI = ov && ov.return_pct !== "" && ov.return_pct != null && !isNaN(Number(ov.return_pct));
    return `
      <tr data-year="${y}" data-seg-id="${seg.id}"${rule ? ` class="from-rule" title="From the ${rule.year} rule"` : ""}>
        <td>${y}${rule && Number(rule.year) === y ? ` <span class="rule-tag">from here on</span>` : ""}</td>
        <td>
          <input type="number" step="0.01" class="num year-cell ${isOverContrib ? 'overridden' : ''}"
            data-yfield="annual_amount" data-year="${y}" data-seg-id="${seg.id}" data-lakh="1"
            placeholder="${toLakh(defaultContrib)}"
            value="${isOverContrib ? toLakh(ov.annual_amount) : ''}">
        </td>
        ${isInvest ? `
        <td>
          <input type="number" class="num year-cell ${isOverROI ? 'overridden' : ''}" step="0.1"
            data-yfield="return_pct" data-year="${y}" data-seg-id="${seg.id}"
            placeholder="${defaultROI}"
            value="${isOverROI ? ov.return_pct : ''}">
        </td>
        ` : ''}
        <td class="actions">
          ${ov ? `<button class="btn-mini" data-clear-year="${y}" data-seg-id="${seg.id}">Reset</button>` : ''}
        </td>
      </tr>
    `;
  }).join("");

  const firstYear = Math.min(ey, Math.max(sy, new Date().getFullYear() + 1));
  const yearOpts = yearList.map(y => `<option value="${y}"${y === firstYear ? " selected" : ""}>${y}</option>`).join("");
  return `
    <div class="year-detail">
      <div class="year-rule-form" data-seg-id="${seg.id}">
        <span>Change the ${noun} from</span>
        <select data-rule="year" aria-label="From year">${yearOpts}</select>
        <span>on:</span>
        <input type="number" step="0.01" min="0" class="num" data-rule="amount" placeholder="${toLakh(plannedAmount(seg, firstYear))}" aria-label="Amount a year, ₹ lakhs"> <span>₹L a year, growing</span>
        <input type="number" step="0.5" class="num" data-rule="growth" value="${Number(seg.yoy_growth_pct || 0)}" aria-label="Growth % a year"> <span>% a year</span>
        <button type="button" class="btn btn-sm" data-rule-apply="${seg.id}">Apply</button>
      </div>
      ${rules.length ? `<ul class="year-rules">${rules.map(r => `<li><span>From <b>${r.year}</b>: ${fmtINR(Number(r.annual_amount || 0))} a year, growing ${Number(r.growth_pct) || 0}% a year</span><button type="button" class="btn-mini" data-rule-del="${r.id}" data-seg-id="${seg.id}">Remove</button></li>`).join("")}</ul>` : ""}
      <div class="muted small" style="margin:6px 0">
        Use the line above when the ${noun} changes from a year on (you can add one for each change). Below, type a value to change just that year; years you type win over the line above. Blank boxes show the plan's amount. ₹ values in lakhs.
      </div>
      <div class="table-scroll" style="max-height:400px">
        <table class="data-table year-detail-table">
          <thead><tr>
            <th>Year</th>
            <th class="num">${isInvest ? "Annual Contribution" : "Annual Amount"} ₹L</th>
            ${isInvest ? '<th class="num">Expected ROI %</th>' : ''}
            <th></th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function wireYearDetailInputs(container) {
  // After adding or removing a "from this year on" rule, redraw the tab you're on (▶ stays open)
  const refresh = () => { renderAll(); };
  container.querySelectorAll("[data-rule-apply]").forEach(btn => {
    btn.onclick = () => {
      const form = btn.closest(".year-rule-form");
      const segId = btn.dataset.ruleApply;
      const year = Number(form.querySelector('[data-rule="year"]').value);
      const amtRaw = form.querySelector('[data-rule="amount"]').value.trim();
      const growth = Number(form.querySelector('[data-rule="growth"]').value || 0);
      const amt = Number(amtRaw);
      if (amtRaw === "" || isNaN(amt) || amt < 0) { toast("Enter the new amount a year, in lakhs", "warn"); return; }
      if (isNaN(growth) || growth < -50 || growth > 100) { toast("Growth should be between -50 and 100%", "warn"); return; }
      const list = appData.projection_segment_yearly || (appData.projection_segment_yearly = []);
      appData.projection_segment_yearly = list.filter(o => !(isCarryRule(o) && String(o.segment_id) === String(segId) && Number(o.year) === year));
      appData.projection_segment_yearly.push({ id: nextId(appData.projection_segment_yearly), segment_id: segId, year, annual_amount: Math.round(amt * 100000), return_pct: "", carry: true, growth_pct: growth, notes: "From this year on" });
      saveAll();
      refresh(btn, segId);
      toast(`From ${year}: ${fmtINR(amt * 100000)} a year, growing ${growth}% a year.`);
    };
  });
  container.querySelectorAll("[data-rule-del]").forEach(btn => {
    btn.onclick = () => {
      appData.projection_segment_yearly = (appData.projection_segment_yearly || []).filter(o => String(o.id) !== String(btn.dataset.ruleDel));
      saveAll();
      refresh(btn, btn.dataset.segId);
    };
  });
  container.querySelectorAll(".year-cell").forEach(inp => {
    inp.addEventListener("change", () => {
      const segId = inp.dataset.segId;
      const year = Number(inp.dataset.year);
      const field = inp.dataset.yfield;
      const val = inp.value.trim();
      let ov = appData.projection_segment_yearly.find(o =>
        !isCarryRule(o) && String(o.segment_id) === String(segId) && Number(o.year) === year
      );
      if (val === "") {
        // Clear this field's override
        if (ov) {
          ov[field] = "";
          // If both fields blank, remove the whole row
          if ((!ov.annual_amount || ov.annual_amount === "") && (!ov.return_pct || ov.return_pct === "")) {
            appData.projection_segment_yearly = appData.projection_segment_yearly.filter(o2 => o2 !== ov);
          }
        }
      } else {
        const n = Number(val);
        if (isNaN(n)) return;
        if (!ov) {
          ov = { id: nextId(appData.projection_segment_yearly), segment_id: segId, year, annual_amount: "", return_pct: "", notes: "" };
          appData.projection_segment_yearly.push(ov);
        }
        // annual_amount input is in lakhs → store as rupees; return_pct stays as percentage
        ov[field] = inp.dataset.lakh === "1" ? n * 100000 : n;
      }
      saveAll();
      // Refresh the year table in place
      const seg = appData.projection_segments.find(s => String(s.id) === String(segId));
      if (seg) {
        const detailTd = inp.closest(".seg-detail-row")?.querySelector("td");
        if (detailTd) {
          detailTd.innerHTML = renderYearDetail(seg);
          wireYearDetailInputs(detailTd);
        }
      }
    });
  });
  container.querySelectorAll("[data-clear-year]").forEach(btn => {
    btn.onclick = () => {
      const segId = btn.dataset.segId;
      const year = Number(btn.dataset.clearYear);
      appData.projection_segment_yearly = appData.projection_segment_yearly.filter(o =>
        isCarryRule(o) || !(String(o.segment_id) === String(segId) && Number(o.year) === year)
      );
      saveAll();
      const seg = appData.projection_segments.find(s => String(s.id) === String(segId));
      if (seg) {
        const detailTd = btn.closest(".seg-detail-row")?.querySelector("td");
        if (detailTd) {
          detailTd.innerHTML = renderYearDetail(seg);
          wireYearDetailInputs(detailTd);
        }
      }
    };
  });
}

function updateSegmentGroupTotals() {
  // Refresh totals shown in group headers without full re-render
  ["income","investment","expense"].forEach(t => {
    const segs = appData.projection_segments.filter(s => s.type === t);
    const total = segs.reduce((sum, s) => sum + effectiveAnnual(s), 0);
    const totalBal = segs.reduce((sum, s) => sum + Number(s.current_balance || 0), 0);
    const header = document.querySelector(`[data-add-type="${t}"]`)?.closest(".seg-group-header")?.querySelector("h4");
    if (header) {
      const label = t === "income" ? "Income" : t === "investment" ? "Investment Contributions" : "Expenses";
      header.textContent = t === "investment"
        ? `${label} (${segs.length}) · Current ${fmtINR(totalBal)} · Base annual ${fmtINR(total)}`
        : `${label} (${segs.length}) · Base annual ${fmtINR(total)}`;
    }
  });
}

/* -------- Historical Net Worth snapshots -------- */
function computeCurrentNetWorth() {
  const invs = (appData.projection_segments || []).filter(s => s.type === "investment");
  const totalAssets = invs.reduce((sum, s) => sum + Number(s.current_balance || 0), 0);
  const totalLiabilities = totalLoans().outstanding;
  return { totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}

function monthKeyFromDate(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

function takeNetWorthSnapshot(force = false) {
  const nw = computeCurrentNetWorth();
  // Skip if no data yet (fresh visitor)
  if (nw.totalAssets === 0 && nw.totalLiabilities === 0 && !force) return null;
  const today = new Date();
  const monthKey = monthKeyFromDate(today);
  const dateStr = today.toISOString().slice(0, 10);
  if (!appData.nw_snapshots) appData.nw_snapshots = [];
  // Update existing snapshot for this month, or add new
  const existing = appData.nw_snapshots.find(s => monthKeyFromDate(new Date(s.date)) === monthKey);
  if (existing) {
    existing.date = dateStr;
    existing.net_worth = nw.netWorth;
    existing.total_assets = nw.totalAssets;
    existing.total_liabilities = nw.totalLiabilities;
  } else {
    appData.nw_snapshots.push({
      id: nextId(appData.nw_snapshots),
      date: dateStr,
      net_worth: nw.netWorth,
      total_assets: nw.totalAssets,
      total_liabilities: nw.totalLiabilities,
      notes: ""
    });
  }
  saveAll();
  return nw;
}

function renderNetWorthHistory() {
  const snaps = (appData.nw_snapshots || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  const wrap = $("#nw-history-wrap");
  const empty = $("#nw-history-empty");
  const deltaEl = $("#nw-delta");

  if (snaps.length < 2) {
    if (wrap) wrap.style.display = "none";
    if (empty) empty.style.display = "block";
    if (deltaEl) deltaEl.textContent = snaps.length === 1
      ? `First snapshot on ${new Date(snaps[0].date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · ${fmtINR(snaps[0].net_worth)}`
      : "Snapshots track your journey · auto-recorded monthly";
    return;
  }
  if (wrap) wrap.style.display = "block";
  if (empty) empty.style.display = "none";

  // Delta: latest vs 1 month ago (previous snapshot) + latest vs 1 year ago
  const latest = snaps[snaps.length - 1];
  const prev = snaps[snaps.length - 2];
  const monthDelta = latest.net_worth - prev.net_worth;
  const monthPct = prev.net_worth > 0 ? (monthDelta / prev.net_worth) * 100 : 0;
  const oneYearAgo = new Date(latest.date);
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const yearRef = snaps.filter(s => new Date(s.date) <= oneYearAgo).pop();
  let deltaText = `<b>${monthDelta >= 0 ? "▲" : "▼"} ${fmtINR(Math.abs(monthDelta))}</b> since ${new Date(prev.date).toLocaleDateString("en-IN", { month: "short", year: "numeric" })} <span class="${monthDelta >= 0 ? 'text-success' : 'text-danger'}">(${monthDelta >= 0 ? '+' : ''}${monthPct.toFixed(1)}%)</span>`;
  if (yearRef && yearRef !== prev) {
    const yearDelta = latest.net_worth - yearRef.net_worth;
    const yearPct = yearRef.net_worth > 0 ? (yearDelta / yearRef.net_worth) * 100 : 0;
    deltaText += ` · <b>${yearDelta >= 0 ? "▲" : "▼"} ${fmtINR(Math.abs(yearDelta))}</b> YoY (${yearDelta >= 0 ? '+' : ''}${yearPct.toFixed(1)}%)`;
  }
  if (deltaEl) deltaEl.innerHTML = deltaText;

  // Chart data
  const labels = snaps.map(s => new Date(s.date).toLocaleDateString("en-IN", { month: "short", year: "2-digit" }));
  makeChart("chart-nw-history", "line", {
    labels,
    datasets: [
      {
        label: "Net Worth (₹L)",
        data: snaps.map(s => +(Number(s.net_worth) / 100000).toFixed(2)),
        borderColor: "#8b5cf6",
        backgroundColor: "rgba(139,92,246,0.14)",
        borderWidth: 2.5,
        fill: true,
        tension: 0.35,
        pointRadius: snaps.length < 25 ? 3 : 0,
        pointBackgroundColor: "#8b5cf6"
      },
      {
        label: "Total Assets (₹L)",
        data: snaps.map(s => +(Number(s.total_assets) / 100000).toFixed(2)),
        borderColor: "#10d9a3",
        backgroundColor: "transparent",
        borderWidth: 1.5,
        borderDash: [4, 4],
        fill: false,
        tension: 0.35,
        pointRadius: 0
      },
      {
        label: "Liabilities (₹L)",
        data: snaps.map(s => +(Number(s.total_liabilities) / 100000).toFixed(2)),
        borderColor: "#f43f5e",
        backgroundColor: "transparent",
        borderWidth: 1.5,
        borderDash: [4, 4],
        fill: false,
        tension: 0.35,
        pointRadius: 0
      }
    ]
  });
}

/* -------- Holdings → Future investment segments -------- */
// Each Future investment segment is fed by holdings: Investments tab rows (matched by Category)
// or Real Estate tab properties. Current Balance = total current value of those holdings;
// Annual Contribution = total Annual Contribution entered on them.
// Segments with no holdings behind them (custom categories, Pension Annuity) are edited on the Future tab.
const SAVINGS_CATEGORY_RE = /^(savings?|savings?\s*account|bank|bank\s*account|cash)$/i;
const SAVINGS_SEG_PATTERN = /saving|cash|bank/i;
const REAL_ESTATE_SEG_PATTERN = /real\s*estate/i;
const HOLDING_CATEGORY_MAP = [
  { segPattern: /^business$/i,                  invCat: /^business$/i, label: "Business" },
  { segPattern: /^equity$/i,                    invCat: /^equity$/i,   label: "Equity" },
  { segPattern: /fd|fixed\s*income/i,           invCat: /^fd$/i,       label: "FD" },
  { segPattern: /^gold$/i,                      invCat: /^gold$/i,     label: "Gold" },
  { segPattern: /retirement|pf\s*\+\s*nps/i,    invCat: /^(retirement|pf|epf|vpf|nps|pf\s*\+\s*nps)$/i, label: "Retirement" },
  // Savings only takes over a segment once at least one Savings holding exists
  { segPattern: SAVINGS_SEG_PATTERN,            invCat: SAVINGS_CATEGORY_RE, label: "Savings", requireHoldings: true },
  // Anything else (a category typed on the Investments tab, or left blank) still counts, here
  { segPattern: /^other investments$/i,          invCat: { test: (c) => !isKnownHoldingCategory(c) }, label: "Other", requireHoldings: true }
];
function isKnownHoldingCategory(cat) {
  return HOLDING_CATEGORY_MAP.some(e => e.label !== "Other" && e.invCat.test(String(cat || "").trim())) || !!customCategoryForHolding(cat);
}

function hasValue(v) {
  return v !== undefined && v !== null && String(v).trim() !== "" && !isNaN(Number(v));
}
function isSavingsCategory(cat) {
  return SAVINGS_CATEGORY_RE.test(String(cat || "").trim());
}
// Invested ₹ for a holding. A savings account with no "invested" entered counts its balance as invested,
// so a bank balance doesn't show up as unrealised gain.
function investedRupees(r) {
  if (!hasValue(r.invested_lakh) && isSavingsCategory(r.category)) return Number(r.current_value_lakh || 0) * 100000;
  return Number(r.invested_lakh || 0) * 100000;
}

// Which holdings feed this Future segment, with their totals in ₹. null = not fed by holdings.
function holdingSourceFor(seg, segments = appData.projection_segments || []) {
  if (!seg || seg.type !== "investment") return null;
  // Built-in rows are found by name; rows for your own categories (Settings) are never mistaken for them
  const owns = (pattern) => segments.find(s => s.type === "investment" && !customCategoryOf(s) && pattern.test(s.name || "")) === seg;
  let rows, tab, label, noun, balanceOf, contribOf;
  const cc = customCategoryOf(seg);
  const m = cc ? null : HOLDING_CATEGORY_MAP.find(e => owns(e.segPattern));
  if (cc) {
    rows = (appData.investments || []).filter(inv => sameName(inv.category, cc.name));
    tab = "investments"; label = cc.name; noun = rows.length === 1 ? "holding" : "holdings";
    balanceOf = r => Number(r.current_value_lakh || 0) * 100000;
    contribOf = r => hasValue(r.annual_contribution_lakh) ? Number(r.annual_contribution_lakh) * 100000 : null;
  } else if (m) {
    rows = (appData.investments || []).filter(inv => m.invCat.test(String(inv.category || "").trim()));
    if (m.requireHoldings && rows.length === 0) return null;
    tab = "investments"; label = m.label; noun = rows.length === 1 ? "holding" : "holdings";
    balanceOf = r => Number(r.current_value_lakh || 0) * 100000;
    contribOf = r => hasValue(r.annual_contribution_lakh) ? Number(r.annual_contribution_lakh) * 100000 : null;
  } else if (owns(REAL_ESTATE_SEG_PATTERN)) {
    rows = appData.real_estate || [];
    tab = "real-estate"; label = "Real Estate"; noun = rows.length === 1 ? "property" : "properties";
    balanceOf = r => Number(r.current_value || 0);
    contribOf = r => hasValue(r.annual_contribution) ? Number(r.annual_contribution) : null;
  } else {
    return null;
  }
  const contribs = rows.map(contribOf).filter(v => v !== null);
  return {
    tab, label,
    tabLabel: tab === "real-estate" ? "Real Estate" : "Investments",
    holdingsText: `${rows.length} ${label} ${noun}`,
    count: rows.length,
    balance: Math.round(rows.reduce((sum, r) => sum + balanceOf(r), 0)),
    contribution: Math.round(contribs.reduce((sum, v) => sum + v, 0)),
    contribSetCount: contribs.length,
    rows
  };
}

// Add a "Savings Account" segment the first time a Savings holding appears (idempotent).
// Skips fresh visitors with no segments at all, like ensurePensionAnnuitySegment.
// Future rows for holdings that don't have one yet. A new account starts with no Future rows, so without
// this its investments (from the Investments tab or Simple mode) never reached the Future tab, the
// Dashboard or the FI card. Each new row starts with a typical return you can change on the Future tab.
const HOLDING_SEGMENT_DEFAULTS = {
  Business: { name: "Business", return_pct: 12, yoy: 5 },
  Equity: { name: "Equity", return_pct: 12, yoy: 5 },
  FD: { name: "FD / Fixed Income", return_pct: 7, yoy: 5 },
  Gold: { name: "Gold", return_pct: 8, yoy: 5 },
  Retirement: { name: "Retirement (PF + NPS)", return_pct: 8, yoy: 5 },
  Savings: { name: "Savings Account", return_pct: 3, yoy: 0 },
  Other: { name: "Other investments", return_pct: 8, yoy: 5 },
  "Real Estate": { name: "Real Estate", return_pct: 6, yoy: 0 }
};
function ensureHoldingSegments() {
  const segs = appData.projection_segments || (appData.projection_segments = []);
  const holdings = appData.investments || [];
  const year = new Date().getFullYear();
  const salary = segs.find(s => s.type === "income" && /salary/i.test(s.name || ""));
  const hasSeg = (re) => segs.some(s => s.type === "investment" && re.test(s.name || ""));
  let added = 0;
  const add = (key, from) => {
    const d = HOLDING_SEGMENT_DEFAULTS[key];
    segs.push({
      id: nextId(segs), name: d.name, type: "investment", monthly_amount: 0, annual_amount: 0,
      yoy_growth_pct: d.yoy, return_pct: d.return_pct, start_year: year,
      end_year: (salary && Number(salary.end_year)) || year + 25, current_balance: 0, category: "", contrib_source: "",
      notes: "Auto-created from " + from + ". ROI is a typical yearly return; change it to suit you."
    });
    added++;
  };
  HOLDING_CATEGORY_MAP.forEach(m => {
    if (hasSeg(m.segPattern)) return;
    if (!holdings.some(inv => m.invCat.test(String(inv.category || "").trim()))) return;
    add(m.label, m.label === "Other" ? "holdings in other categories (Investments tab)" : m.label + " holdings (Investments tab)");
  });
  if ((appData.real_estate || []).some(r => Number(r.current_value) > 0) && !hasSeg(REAL_ESTATE_SEG_PATTERN)) add("Real Estate", "your properties (Real Estate tab)");
  // Your own categories (Settings): a Future row once a holding uses one
  customCats().forEach(c => {
    if (segs.some(s => s.type === "investment" && sameName(s.category, c.name))) return;
    if (!holdings.some(inv => sameName(inv.category, c.name))) return;
    segs.push({
      id: nextId(segs), name: String(c.name).trim(), type: "investment", monthly_amount: 0, annual_amount: 0,
      yoy_growth_pct: Number(c.step_up_pct) || 0, return_pct: hasValue(c.return_pct) ? Number(c.return_pct) : 8, start_year: year,
      end_year: hasValue(c.until) ? Number(c.until) : lastWorkYear(), current_balance: 0, category: String(c.name).trim(), contrib_source: "",
      notes: "Your category from Settings → Investment categories."
    });
    added++;
  });
  if (added) saveAll();
  return added > 0;
}

function syncInvestmentBalancesFromHoldings(persist = true) {
  // Gold with grams in its notes is valued at today's rate first (js/gold.js)
  if (typeof applyGoldRate === "function") { try { applyGoldRate(); } catch (e) { console.warn("gold:", e); } }
  let updated = 0;
  if (ensureHoldingSegments()) updated++;
  const segments = appData.projection_segments || [];
  segments.forEach(seg => {
    if (seg.type !== "investment") return;
    const src = holdingSourceFor(seg, segments);
    let changed = false;
    // Return, SIP step-up and the year contributions stop come from Settings → Investment categories
    // (the return is the average of the holdings' own returns, by value; blank ones use the category's)
    const cat = categoryForSegment(seg, segments);
    if (cat) {
      const ret = categoryReturnFor(cat, src);
      if (Number(seg.return_pct) !== ret) { seg.return_pct = ret; changed = true; }
      // Contributions count from this year: "Annual Contrib" on the Investments tab is this year's amount
      if (cat.key !== "Annuity") {
        const thisYear = new Date().getFullYear();
        if (Number(seg.start_year) !== thisYear) { seg.start_year = thisYear; changed = true; }
      }
      if (!cat.noContrib) {
        const yoy = Number(cat.step_up_pct) || 0;
        const end = hasValue(cat.until) ? Number(cat.until) : lastWorkYear();
        if (Number(seg.yoy_growth_pct || 0) !== yoy) { seg.yoy_growth_pct = yoy; changed = true; }
        if (Number(seg.end_year) !== end) { seg.end_year = end; changed = true; }
      }
    }
    // A row Vault made from holdings (Other investments, Savings Account) goes to 0 when its last holding
    // moves to another category, so that money isn't counted twice
    if (!src && cat && (cat.key === "Other" || cat.key === "Savings") && /^Auto-created/.test(seg.notes || "")) {
      if (Number(seg.current_balance || 0) !== 0) { seg.current_balance = 0; changed = true; }
      if (seg.contrib_source === "holdings" && (Number(seg.annual_amount || 0) !== 0 || Number(seg.monthly_amount || 0) !== 0)) { seg.annual_amount = 0; seg.monthly_amount = 0; changed = true; }
    }
    if (!src) { if (changed) updated++; return; }
    if (Number(seg.current_balance || 0) !== src.balance) {
      seg.current_balance = src.balance;
      changed = true;
    }
    // Contributions: once any holding in this category has an Annual Contribution, holdings drive the
    // segment for good (blank holdings then count as 0). Until then the segment keeps its saved plan
    // value, so plans entered before this column existed are never wiped.
    if (src.contribSetCount > 0 && seg.contrib_source !== "holdings") {
      seg.contrib_source = "holdings";
      changed = true;
    }
    if (seg.contrib_source === "holdings" &&
        (Number(seg.annual_amount || 0) !== src.contribution || Number(seg.monthly_amount || 0) !== 0)) {
      seg.annual_amount = src.contribution;
      seg.monthly_amount = 0;
      changed = true;
    }
    if (changed) updated++;
  });

  if (persist && updated > 0) saveAll();
  return { updated };
}

/* -------- Investment categories (Settings → Investment categories) -------- */
// Built-in categories keep how they behave: which Future row they feed, how they're taxed, whether they're
// locked until 60. You choose their default return, SIP step-up and the year contributions stop.
// Categories you add get their own Future row, and you choose all of that too.
// Saved in assumptions: inv_cat_settings { key: { return_pct, step_up_pct, until } } and inv_custom_cats [ … ].
const BUILTIN_INV_CATS = [
  { key: "Equity", name: "Equity", tax: "equity", spendable: true, hint: "Mutual funds, stocks" },
  { key: "FD", name: "FD", tax: "interest", spendable: true, hint: "Fixed and recurring deposits" },
  { key: "Gold", name: "Gold", tax: "gains", spendable: true },
  { key: "Savings", name: "Savings", tax: "interest", spendable: true, hint: "Bank savings accounts" },
  { key: "Retirement", name: "Retirement", tax: "free", spendable: false, hint: "PF, EPF, VPF, NPS", taxText: "Tax-free (an NPS lump sum above 60% is taxed)" },
  { key: "Business", name: "Business", tax: "gains", spendable: true },
  { key: "Other", name: "Other", tax: "gains", spendable: true, hint: "Holdings in categories not listed here" },
  { key: "Real Estate", name: "Real Estate", tax: "gains", spendable: true, hint: "Properties on the Real Estate tab", noContrib: true },
  { key: "Annuity", name: "Pension annuity", tax: "pension", spendable: false, hint: "Bought with part of PF/NPS when it unlocks; pays this % a year", noContrib: true, taxText: "Taxed as income" }
];
const INV_TAX_KINDS = ["equity", "gains", "interest", "free"];
const INV_TAX_TEXT = {
  equity: "Like equity: 12.5% on gains above ₹1.25L a year, when sold",
  gains: "Like gold or property: 12.5% on gains, when sold",
  interest: "Like FD: growth taxed every year at your slab rate",
  free: "Tax-free (like PPF)"
};
const sameName = (a, b) => String(a == null ? "" : a).trim().toLowerCase() === String(b == null ? "" : b).trim().toLowerCase();
function customCats() {
  const c = (appData.assumptions || {}).inv_custom_cats;
  return Array.isArray(c) ? c : [];
}
function customCategoryForHolding(cat) {
  if (!String(cat == null ? "" : cat).trim()) return null;
  return customCats().find(c => sameName(c.name, cat)) || null;
}
// Your own category behind a Future row (its "category" field), or null
function customCategoryOf(seg) {
  if (!seg || seg.type !== "investment" || !seg.category) return null;
  return customCategoryForHolding(seg.category);
}
// The Future row a built-in category feeds (found by name, as before), or null
function builtinSegment(key, segs = appData.projection_segments || []) {
  const inv = segs.filter(s => s.type === "investment" && !customCategoryOf(s));
  if (key === "Real Estate") return inv.find(s => REAL_ESTATE_SEG_PATTERN.test(s.name || "")) || null;
  if (key === "Annuity") return inv.find(s => ANNUITY_SEG_RE.test(s.name || "")) || null;
  const m = HOLDING_CATEGORY_MAP.find(e => e.label === key);
  return m ? inv.find(s => m.segPattern.test(s.name || "")) || null : null;
}
function categoryDefaults(key) {
  const d = HOLDING_SEGMENT_DEFAULTS[key] || (key === "Annuity" ? { return_pct: 6, yoy: 0 } : { return_pct: 8, yoy: 5 });
  return { return_pct: d.return_pct, step_up_pct: d.yoy, until: "" };
}
// What a built-in category's Future row uses today, so moving these settings to Settings changes nothing
function seededCatSettings(key) {
  const seg = builtinSegment(key);
  const d = categoryDefaults(key);
  if (!seg) return d;
  const src = holdingSourceFor(seg);
  const perHolding = !!(src && src.rows && src.rows.some(r => hasValue(r.return_pct)));
  return {
    return_pct: !perHolding && hasValue(seg.return_pct) ? Number(seg.return_pct) : d.return_pct,
    step_up_pct: hasValue(seg.yoy_growth_pct) ? Number(seg.yoy_growth_pct) : d.step_up_pct,
    until: !hasValue(seg.end_year) || Number(seg.end_year) === lastWorkYear() ? "" : Number(seg.end_year)
  };
}
function builtinCatSettings(key) {
  const saved = ((appData.assumptions || {}).inv_cat_settings || {})[key];
  return saved ? Object.assign(categoryDefaults(key), saved) : seededCatSettings(key);
}
// Every category: built-in ones first, then yours
function investmentCategories() {
  const builtins = BUILTIN_INV_CATS.map(c => Object.assign({ builtin: true }, c, builtinCatSettings(c.key)));
  const customs = customCats().map(c => Object.assign({ builtin: false, key: null, spendable: true, tax: "interest", return_pct: 8, step_up_pct: 0, until: "" }, c,
    { tax: INV_TAX_KINDS.includes(c.tax) ? c.tax : "interest", spendable: c.spendable !== false }));
  return builtins.concat(customs);
}
// The category a Future row belongs to, or null (rows made by hand on the Future tab before)
function categoryForSegment(seg, segs = appData.projection_segments || []) {
  if (!seg || seg.type !== "investment") return null;
  const all = investmentCategories();
  const cc = customCategoryOf(seg);
  if (cc) return all.find(c => !c.builtin && sameName(c.name, cc.name)) || null;
  for (const c of all) if (c.builtin && builtinSegment(c.key, segs) === seg) return c;
  return null;
}
// A Future row's return: its holdings' own returns averaged by value; holdings with none use the category's
function categoryReturnFor(cat, src) {
  const d = hasValue(cat.return_pct) ? Number(cat.return_pct) : 8;
  if (!src || src.tab !== "investments" || !src.rows || !src.rows.length) return d;
  let sum = 0, w = 0;
  src.rows.forEach(r => {
    const v = Math.max(0, Number(r.current_value_lakh || 0));
    sum += v * (hasValue(r.return_pct) ? Number(r.return_pct) : d);
    w += v;
  });
  return w > 0 ? Math.round(sum / w * 100) / 100 : d;
}
// Yearly contributions saved on the Future tab before holdings had their own "Annual Contrib": put them on
// the holdings (split by current value when a category has several), so the Investments and Real Estate tabs
// show what the plan uses. The plan doesn't change. Returns what was moved.
function moveSavedContributionsToHoldings() {
  const segs = appData.projection_segments || [];
  const moved = [];
  segs.forEach(seg => {
    if (seg.type !== "investment" || seg.contrib_source === "holdings") return;
    const amt = Math.round(effectiveAnnual(seg));
    if (!(amt > 0)) return;
    const src = holdingSourceFor(seg, segs);
    if (!src || src.contribSetCount > 0 || !src.rows.length) return;
    const isRE = src.tab === "real-estate";
    const val = (r) => Math.max(0, Number(isRE ? r.current_value : r.current_value_lakh) || 0);
    const total = src.rows.reduce((t, r) => t + val(r), 0);
    const order = src.rows.slice().sort((a, b) => val(b) - val(a));
    let given = 0;
    order.slice(1).forEach(r => {
      const share = Math.round(amt * (total > 0 ? val(r) / total : 1 / order.length) / 1000) * 1000;
      given += share;
      if (isRE) r.annual_contribution = share; else r.annual_contribution_lakh = share / 100000;
    });
    const rest = amt - given;                                   // the largest holding gets the rest
    if (isRE) order[0].annual_contribution = rest; else order[0].annual_contribution_lakh = Math.round(rest / 10) / 10000;
    moved.push(`${src.label} ${fmtINR(amt)}`);
  });
  return moved;
}

// When your data first loads: save what each built-in category uses today (from its Future row)
function ensureInvestmentCategorySettings() {
  const A = appData.assumptions || {};
  const saved = Object.assign({}, A.inv_cat_settings || {});
  let added = 0;
  BUILTIN_INV_CATS.forEach(c => { if (!saved[c.key]) { saved[c.key] = seededCatSettings(c.key); added++; } });
  if (!added) return false;
  appData.assumptions = Object.assign({}, A, { inv_cat_settings: saved });
  return true;
}
// Names you can't use for your own category: built-in ones and the names that already mean them
function builtinCategoryClash(name) {
  const n = String(name || "").trim();
  if (!n) return "Give the category a name";
  if (/^(other|other investments|real\s*estate|pension annuity|annuity)$/i.test(n)) return `“${n}” is already a built-in category`;
  const m = HOLDING_CATEGORY_MAP.find(e => e.label !== "Other" && e.invCat.test(n));
  if (m) return `“${n}” already counts as ${m.label}`;
  return "";
}
// A sensible tax type for a new category, from its name (you can change it)
function guessTaxKind(name) {
  const n = String(name || "").toLowerCase();
  if (/\b(ppf|ssy|sukanya|epf)\b/.test(n)) return "free";
  if (/mutual|\bmf\b|stock|share|equity|elss|index|etf|smallcase|ulip/.test(n)) return "equity";
  if (/gold|silver|sgb|reit|invit|property|land|crypto|bitcoin|art|startup|angel/.test(n)) return "gains";
  return "interest";
}
function mcVolatilityFor(seg) {
  const cc = customCategoryOf(seg);
  if (cc) return { equity: 0.18, gains: 0.15, interest: 0.02, free: 0.01 }[INV_TAX_KINDS.includes(cc.tax) ? cc.tax : "interest"];
  return getMCVolatility(seg.name);
}

/* -------- Milestone rebalancing helpers -------- */
// Find segment ids/indices by name pattern (case-insensitive).
function buildSegmentIndex(investments, mode = "id") {
  const find = (pattern) => {
    const seg = investments.find(s => pattern.test(s.name || ""));
    if (!seg) return null;
    return mode === "id" ? seg.id : investments.indexOf(seg);
  };
  return {
    equity: find(/\bequity\b/i),
    fd: find(/\bfd\b|fixed\s*income/i),
    retirement: find(/retirement|pf\s*\+\s*nps|^pf$|^nps$/i),
    pension: find(/pension|annuity/i)
  };
}

function applyMilestones(balances, segIdx, year, assumptions, flags) {
  const rebalYr = Number(assumptions.rebalance_year) || 0;
  const npsYr = Number(assumptions.nps_unlock_year) || 0;
  const annuityPct = (Number(assumptions.nps_annuity_pct) || 40) / 100;

  // 1) Equity → FD/Debt rebalance
  if (rebalYr && year >= rebalYr && !flags.equityRebalanced) {
    if (segIdx.equity != null && segIdx.fd != null && (balances[segIdx.equity] || 0) > 0) {
      balances[segIdx.fd] = (balances[segIdx.fd] || 0) + balances[segIdx.equity];
      balances[segIdx.equity] = 0;
    }
    flags.equityRebalanced = true;
  }

  // 2) PF/NPS redemption: split 60% → FD, 40% → Pension Annuity
  if (npsYr && year >= npsYr && !flags.npsRedeemed) {
    if (segIdx.retirement != null && (balances[segIdx.retirement] || 0) > 0) {
      const bal = balances[segIdx.retirement];
      const toLiquid = bal * (1 - annuityPct);
      const toAnnuity = bal * annuityPct;
      if (segIdx.fd != null) balances[segIdx.fd] = (balances[segIdx.fd] || 0) + toLiquid;
      if (segIdx.pension != null) balances[segIdx.pension] = (balances[segIdx.pension] || 0) + toAnnuity;
      else if (segIdx.fd != null) balances[segIdx.fd] += toAnnuity;  // fallback if no annuity segment
      balances[segIdx.retirement] = 0;
    }
    flags.npsRedeemed = true;
  }
}

// Ensure Pension Annuity segment exists for users who already have other segments (idempotent).
// Skips entirely if the user has no segments at all (fresh visitor — we don't auto-create).
function ensurePensionAnnuitySegment() {
  if (!appData.projection_segments || appData.projection_segments.length === 0) return;
  const hasPension = appData.projection_segments.some(s => /pension|annuity/i.test(s.name || ""));
  if (!hasPension) {
    appData.projection_segments.push({
      id: nextId(appData.projection_segments),
      name: "Pension Annuity",
      type: "investment",
      monthly_amount: 0,
      annual_amount: 0,
      yoy_growth_pct: 0,
      return_pct: 6,
      start_year: 2049,
      end_year: 2090,
      current_balance: 0,
      notes: "Auto-created. Receives 40% of PF+NPS at age 60 (regulatory annuity)."
    });
    saveAll();
  }
}

/* -------- Monte Carlo Simulation -------- */
const MC_VOLATILITY = {
  business:     0.30,
  equity:       0.18,
  gold:         0.15,
  "real estate": 0.08,
  retirement:   0.04,
  "pf + nps":   0.05,
  pf:           0.03,
  nps:          0.06,
  "fd / fixed": 0.02,
  "fixed income": 0.02,
  fd:           0.02,
  "pension annuity": 0.015,
  annuity:      0.015,
  pension:      0.02,
  savings:      0.005,
  cash:         0.005
};
const mcVolCache = new Map();
function getMCVolatility(name) {
  const key = String(name || "");
  if (mcVolCache.has(key)) return mcVolCache.get(key);
  const v = getMCVolatilityUncached(name);
  mcVolCache.set(key, v);
  return v;
}
// How strongly a category moves with the market (1 = in step, 0 = on its own): equity most, gold hardly at all
function mcCorrelationFor(seg) {
  const cc = customCategoryOf(seg);
  if (cc) return { equity: 0.9, gains: 0.2, interest: 0.1, free: 0.05 }[INV_TAX_KINDS.includes(cc.tax) ? cc.tax : "interest"];
  const n = String(seg.name || "").toLowerCase();
  if (/equity|stock|mutual|business/.test(n)) return 0.9;
  if (/nps|retirement|\bpf\b|provident/.test(n)) return 0.5;
  if (/real estate|property/.test(n)) return 0.3;
  if (/bond/.test(n)) return 0.2;
  if (/gold|silver/.test(n)) return 0;
  return 0.1;
}
// A random-return function for one simulated future: each year one shared "market" draw plus each category's own
function mcRandomReturn() {
  const yearZ = {};
  return (seg, year) => {
    const z = yearZ[year] != null ? yearZ[year] : (yearZ[year] = randNormal());
    const r = mcCorrelationFor(seg);
    return returnAtYear(seg, year) + mcVolatilityFor(seg) * (r * z + Math.sqrt(1 - r * r) * randNormal());
  };
}
function getMCVolatilityUncached(name) {
  const n = (name || "").toLowerCase();
  // longest-match wins
  const keys = Object.keys(MC_VOLATILITY).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (n.includes(k)) return MC_VOLATILITY[k];
  }
  return 0.10;
}
function randNormal() {
  let u = Math.random();
  while (u === 0) u = Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function runMonteCarlo(numSims = 200) {
  // Same engine as the Future tab and the FI card; only investment returns are random
  const plan = simulatePlan({ payOffLoans: true });
  const years = plan.length - 1;
  const yearStream = plan.map(r => ({ year: r.year, income: r.income, expense: r.expense }));
  const allPaths = [], usablePaths = [], shortYears = [];
  let alivePaths = 0;
  for (let sim = 0; sim < numSims; sim++) {
    const rows = simulatePlan({ payOffLoans: true, randomReturn: mcRandomReturn() });
    allPaths.push(rows.map(r => Math.max(0, r.total)));
    usablePaths.push(rows.map(r => r.usable));
    const short = rows.find(r => r.unpaid > 0);
    if (short) shortYears.push(short.year); else alivePaths++;
  }

  const percentile = (sortedArr, p) => sortedArr[Math.min(sortedArr.length - 1, Math.max(0, Math.floor(sortedArr.length * p)))];
  const p10 = [], p25 = [], p50 = [], p75 = [], p90 = [];
  for (let i = 0; i <= years; i++) {
    const yearVals = allPaths.map(p => p[i]).sort((a, b) => a - b);
    p10.push(percentile(yearVals, 0.10));
    p25.push(percentile(yearVals, 0.25));
    p50.push(percentile(yearVals, 0.50));
    p75.push(percentile(yearVals, 0.75));
    p90.push(percentile(yearVals, 0.90));
  }
  // When half the simulated futures have run short (if they do)
  shortYears.sort((a, b) => a - b);
  const medianDeathYear = shortYears.length * 2 > numSims ? shortYears[Math.floor(numSims / 2)] : null;
  let peakIdx = 0;
  for (let i = 1; i <= years; i++) if (p50[i] > p50[peakIdx]) peakIdx = i;

  return {
    successRate: alivePaths / numSims * 100,
    years: yearStream.map(y => y.year),
    yearStream,
    p10, p25, p50, p75, p90,
    final: { p10: p10[years], p50: p50[years], p90: p90[years] },
    peakYear: yearStream[peakIdx].year, peakValue: p50[peakIdx], medianDeathYear,
    numSims
  };
}

function renderMonteCarlo() {
  const result = runMonteCarlo(200);
  const kpis = $("#mc-kpis");
  if (kpis) {
    const successColor = result.successRate >= 80 ? "text-success" : result.successRate >= 50 ? "text-warning" : "text-danger";
    kpis.innerHTML = `
      <div class="mc-kpi mc-kpi-primary">
        <div class="mc-kpi-label">Success Rate</div>
        <div class="mc-kpi-value ${successColor}">${fmtPct(result.successRate)}</div>
        <div class="mc-kpi-meta">${result.numSims} simulations · % that never run short</div>
      </div>
      <div class="mc-kpi">
        <div class="mc-kpi-label">Worst Case (10th)</div>
        <div class="mc-kpi-value">${fmtINR(result.final.p10)}</div>
        <div class="mc-kpi-meta">Bottom 10% of outcomes</div>
      </div>
      <div class="mc-kpi">
        <div class="mc-kpi-label">Median Outcome</div>
        <div class="mc-kpi-value">${fmtINR(result.final.p50)}</div>
        <div class="mc-kpi-meta">Most likely net worth</div>
      </div>
      <div class="mc-kpi">
        <div class="mc-kpi-label">Best Case (90th)</div>
        <div class="mc-kpi-value">${fmtINR(result.final.p90)}</div>
        <div class="mc-kpi-meta">Top 10% of outcomes</div>
      </div>
    `;
  }

  // Apply real-return adjustment to MC results if toggle is on
  const isReal = $("#real-return-toggle")?.checked || false;
  const inflation = (Number(appData.assumptions.inflation_pct) || 6) / 100;
  const startYear = new Date().getFullYear();
  const adj = (arr) => isReal ? arr.map((v, i) => v / Math.pow(1 + inflation, i)) : arr;

  const labels = result.years;
  const toL = (a) => a.map(v => +(v / 100000).toFixed(2));
  makeChart("chart-monte-carlo", "line", {
    labels,
    datasets: [
      {
        label: "Worst (10th %ile)",
        data: toL(adj(result.p10)),
        borderColor: "#f43f5e",
        backgroundColor: "rgba(244,63,94,0.10)",
        borderWidth: 1.5,
        borderDash: [4, 4],
        fill: false,
        tension: 0.3,
        pointRadius: 0
      },
      {
        label: "Median (50th %ile)",
        data: toL(adj(result.p50)),
        borderColor: "#8b5cf6",
        backgroundColor: "rgba(139,92,246,0.12)",
        borderWidth: 2.5,
        fill: true,
        tension: 0.3,
        pointRadius: 0
      },
      {
        label: "Best (90th %ile)",
        data: toL(adj(result.p90)),
        borderColor: "#10d9a3",
        backgroundColor: "rgba(16,217,163,0.06)",
        borderWidth: 1.5,
        borderDash: [4, 4],
        fill: false,
        tension: 0.3,
        pointRadius: 0
      }
    ]
  });

  // Verdict + diagnostics
  const verdictEl = $("#mc-explanation");
  const diagEl = $("#mc-diagnostics");
  if (verdictEl) {
    const sr = result.successRate;
    let tone = "good", title = "Very Robust";
    if (sr >= 90)      { tone = "good";   title = "Very Robust"; }
    else if (sr >= 75) { tone = "good";   title = "Robust"; }
    else if (sr >= 50) { tone = "warn";   title = "Moderate Risk"; }
    else if (sr >= 25) { tone = "warn";   title = "Fragile"; }
    else               { tone = "danger"; title = "Plan Fails"; }
    const blurb = sr >= 75 ? "Your plan survives most simulated futures."
      : sr >= 50 ? "About half of simulated futures sustain to horizon. Build margin."
      : "Most simulated futures deplete the corpus before horizon. Action required.";
    verdictEl.innerHTML = `<div class="mc-verdict-${tone}"><span class="mc-verdict-title">${title}</span> · ${blurb}</div>`;
  }

  if (diagEl) {
    const segs = appData.projection_segments || [];
    const incomes = segs.filter(s => s.type === "income");
    const expenses = segs.filter(s => s.type === "expense");
    const investments = segs.filter(s => s.type === "investment");
    const annualIncome = incomes.reduce((s,r) => s + effectiveAnnual(r), 0);
    const annualExpense = expenses.reduce((s,r) => s + effectiveAnnual(r), 0);
    const annualContrib = investments.reduce((s,r) => s + effectiveAnnual(r), 0);
    const netCash = annualIncome - annualExpense - annualContrib;

    const items = [];
    items.push(`<div class="mc-diag-item"><span class="mc-diag-label">Peak corpus (median)</span><span class="mc-diag-val">${fmtINR(result.peakValue)} in ${result.peakYear}</span></div>`);
    if (result.medianDeathYear) {
      items.push(`<div class="mc-diag-item warn"><span class="mc-diag-label">Half the futures run short by</span><span class="mc-diag-val">${result.medianDeathYear}${ageIn(result.medianDeathYear) != null ? " (age " + ageIn(result.medianDeathYear) + ")" : ""}</span></div>`);
    }
    items.push(`<div class="mc-diag-item ${netCash < 0 ? 'danger' : 'good'}"><span class="mc-diag-label">Year-1 net cash flow</span><span class="mc-diag-val">${fmtINR(netCash)} (income ${fmtINR(annualIncome)} − expense ${fmtINR(annualExpense)} − savings ${fmtINR(annualContrib)})</span></div>`);
    // Milestones
    const rebalYr = Number(appData.assumptions.rebalance_year) || 0;
    const npsYr = Number(appData.assumptions.nps_unlock_year) || 0;
    const annuityPct = Math.round(annuityShare() * 100);
    if (rebalYr) {
      items.push(`<div class="mc-diag-item good"><span class="mc-diag-label">Equity → Debt rebalance</span><span class="mc-diag-val">${rebalYr}${ageIn(rebalYr) != null ? " (age " + ageIn(rebalYr) + ")" : ""} · cuts sequence risk</span></div>`);
    }
    if (npsYr) {
      items.push(`<div class="mc-diag-item good"><span class="mc-diag-label">PF/NPS unlock</span><span class="mc-diag-val">${npsYr}${ageIn(npsYr) != null ? " (age " + ageIn(npsYr) + ")" : ""} · ${100-annuityPct}% to FD, ${annuityPct}% buys a pension</span></div>`);
    }

    // Suggestions
    const fixes = [];
    if (netCash < 0) {
      fixes.push(`<b>Cash-flow shortfall today</b>: your income (${fmtINR(annualIncome)}) doesn't cover expenses + contributions. Either raise Salary, cut Expenses, or reduce planned Investment Contributions.`);
    }
    const salary = investments.length && incomes.find(s => /salary/i.test(s.name || ""));
    if (salary && Number(salary.end_year) < 2055) {
      fixes.push(`<b>Salary ends in ${salary.end_year}</b>${ageIn(Number(salary.end_year)) != null ? " (age " + ageIn(Number(salary.end_year)) + ")" : ""}. After that, expenses run the corpus down. Extend Salary end year or add other income streams (Rental, Consulting).`);
    }
    const rental = incomes.find(s => /rental|rent income/i.test(s.name || ""));
    if (rental && effectiveAnnual(rental) === 0) {
      fixes.push(`<b>Rental income is ₹0</b>. With ${appData.real_estate?.length || 0} properties on file, you could project rental income — even 2% yield on real estate adds material support.`);
    }
    if (annualContrib < annualIncome * 0.2) {
      fixes.push(`<b>Savings rate is ${fmtPct(annualIncome > 0 ? annualContrib / annualIncome * 100 : 0)}</b>. A 25-40% savings rate during peak earning years dramatically improves outcomes.`);
    }
    if (fixes.length) {
      items.push(`<div class="mc-fixes"><b>Suggested fixes</b><ul>${fixes.map(f => '<li>' + f + '</li>').join('')}</ul></div>`);
    }
    diagEl.innerHTML = items.join("");
  }
}

/* -------- Editable projection table -------- */
function renderProjectionTable(series) {
  const tbl = $("#tbl-projections");
  if (!tbl) return;
  tbl.innerHTML = `
    <thead><tr>
      <th>Year</th><th>Age</th><th>Phase</th>
      <th class="num">Total Assets (₹L)</th>
      <th class="num" title="Money you could spend that year: not PF/NPS before it unlocks, not property you keep">Can use (₹L)</th>
      <th class="num">Income (₹L)</th>
      <th class="num">Expense (₹L)</th>
      <th class="num" title="Tax paid that year: on gains when selling, on interest, pension and other income">Tax (₹L)</th>
      <th class="num">Net Δ (₹L)</th>
      <th>Notes</th>
      <th class="actions"></th>
    </tr></thead>
    <tbody>
      ${series.map(r => `
        <tr ${r.locked ? 'class="locked-row"' : ''} data-year="${r.year}">
          <td>${r.year}</td>
          <td>${r.age}</td>
          <td>${escapeHtml(r.phase)}</td>
          <td class="num"><input type="number" step="0.01" data-proj-field="total_assets_lakh" value="${r.total_assets_lakh}"></td>
          <td class="num">${r.usable_lakh != null ? r.usable_lakh : ""}${Number(r.short_lakh) > 0 ? ` <span class="short-badge" title="Money you can use ran out: this much of the year's expenses isn't covered">short ${r.short_lakh}</span>` : ""}</td>
          <td class="num"><input type="number" step="0.01" data-proj-field="annual_income_lakh" value="${r.annual_income_lakh}"></td>
          <td class="num"><input type="number" step="0.01" data-proj-field="annual_expense_lakh" value="${r.annual_expense_lakh}"></td>
          <td class="num" data-col="tax">${r.tax_lakh != null ? r.tax_lakh : ""}</td>
          <td class="num ${r.net_change_lakh < 0 ? 'diff-over' : 'diff-under'}">${r.net_change_lakh >= 0 ? '+' : ''}${r.net_change_lakh}</td>
          <td><input type="text" data-proj-field="notes" value="${escapeHtml(r.notes || '')}"></td>
          <td class="actions">
            ${r.locked ? `<span title="Locked - manually overridden" class="lock-icon">🔒</span><button class="btn-mini" data-unlock="${r.year}">Unlock</button>` : ''}
          </td>
        </tr>
      `).join("")}
    </tbody>
  `;
  tbl.querySelectorAll("input[data-proj-field]").forEach(inp => {
    inp.addEventListener("change", () => {
      const tr = inp.closest("tr");
      const year = Number(tr.dataset.year);
      const field = inp.dataset.projField;
      let row = appData.future_projections.find(r => Number(r.year) === year);
      if (!row) {
        row = { id: nextId(appData.future_projections), year };
        appData.future_projections.push(row);
      }
      const v = field === "notes" ? inp.value : Number(inp.value);
      row[field] = v;
      row.locked = "true"; // any manual edit locks the row
      saveAll();
      renderProjections();
    });
  });
  tbl.querySelectorAll("[data-unlock]").forEach(btn => {
    btn.onclick = () => {
      const year = Number(btn.dataset.unlock);
      const row = appData.future_projections.find(r => Number(r.year) === year);
      if (row) row.locked = "";
      saveAll();
      renderProjections();
    };
  });
}

/* -------------------- Generic Table Renderer -------------------- */
function renderTable(tableId, rows, columns, entityName, opts = {}) {
  const tbl = $("#" + tableId);
  if (!tbl) return;
  const headerCells = columns.map(c => `<th class="${c.num ? 'num' : ''}">${escapeHtml(c.label)}</th>`).join("");
  const actionHeader = opts.noEdit ? "" : `<th class="actions">Actions</th>`;
  const bodyRows = rows.map((row) => {
    const cells = columns.map(c => {
      let v = row[c.key];
      if (v === undefined || v === null) v = "";
      if (c.fmt) v = c.fmt(v);
      else if (c.num && typeof v === "number") v = v.toLocaleString("en-IN");
      return `<td class="${c.num ? 'num' : ''}">${escapeHtml(v)}</td>`;
    }).join("");
    const actions = opts.noEdit ? "" : `
      <td class="actions">
        <button class="btn-mini" data-action="edit" data-entity="${entityName}" data-id="${row.id}">Edit</button>
        <button class="btn-mini danger" data-action="delete" data-entity="${entityName}" data-id="${row.id}">Delete</button>
      </td>
    `;
    return `<tr>${cells}${actions}</tr>`;
  }).join("");
  tbl.innerHTML = `<thead><tr>${headerCells}${actionHeader}</tr></thead><tbody>${bodyRows || `<tr><td colspan="${columns.length + 1}" class="muted">No data. Import CSV or click + Add.</td></tr>`}</tbody>`;
  // Wire actions
  tbl.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const entity = btn.dataset.entity;
      if (btn.dataset.action === "edit") openEditModal(entity, id);
      else if (btn.dataset.action === "delete") deleteRow(entity, id);
    });
  });
}

/* -------------------- Add / Edit / Delete -------------------- */
function openEditModal(entityName, id, prefill = {}) {
  const columns = CSV_SCHEMAS[entityName];
  const row = id ? appData[entityName].find(r => String(r.id) === String(id)) : { ...prefill };
  const isNew = !row || !row.id;
  $("#modal-title").textContent = (isNew ? "Add " : "Edit ") + entityName.replace(/_/g, " ");

  // For transactions, prefill with helpful defaults and use datalists
  if (entityName === "transactions" && isNew) {
    row.date = new Date().toISOString().slice(0, 10);
    row.card = row.card || "Cash";
  }

  // Build datalists for entities with predefined dropdown values
  let datalistsHtml = "";
  if (entityName === "transactions") {
    datalistsHtml = `
      <datalist id="dl-category">${getCategories().map(c => `<option value="${escapeHtml(c)}"></option>`).join("")}</datalist>
      <datalist id="dl-subcategory">${getSubcategories().map(c => `<option value="${escapeHtml(c)}"></option>`).join("")}</datalist>
      <datalist id="dl-card">${getCards().map(c => `<option value="${escapeHtml(c)}"></option>`).join("")}</datalist>
    `;
  } else if (entityName === "investments") {
    datalistsHtml = `
      <datalist id="dl-inv-term">${INVESTMENT_TERMS.map(v => `<option value="${escapeHtml(v)}"></option>`).join("")}</datalist>
      <datalist id="dl-inv-owner">${getInvestmentOwners().map(v => `<option value="${escapeHtml(v)}"></option>`).join("")}</datalist>
    `;
  } else if (entityName === "real_estate") {
    datalistsHtml = `
      <datalist id="dl-re-owner">${getInvestmentOwners().map(v => `<option value="${escapeHtml(v)}"></option>`).join("")}</datalist>
    `;
  }

  $("#modal-body").innerHTML = datalistsHtml + columns.map(col => {
    if (col === "id") return "";
    const val = row ? (row[col] ?? "") : "";
    let inputHtml;
    if (entityName === "transactions" && col === "category") {
      inputHtml = `<input type="text" list="dl-category" data-field="${col}" value="${escapeHtml(val)}" autocomplete="off" placeholder="Pick or type new…">`;
    } else if (entityName === "transactions" && col === "subcategory") {
      inputHtml = `<input type="text" list="dl-subcategory" data-field="${col}" value="${escapeHtml(val)}" autocomplete="off" placeholder="Pick or type new…">`;
    } else if (entityName === "transactions" && col === "card") {
      inputHtml = `<input type="text" list="dl-card" data-field="${col}" value="${escapeHtml(val)}" autocomplete="off" placeholder="Pick or type new…">`;
    } else if (entityName === "investments" && col === "term") {
      inputHtml = `<input type="text" list="dl-inv-term" data-field="${col}" value="${escapeHtml(val)}" autocomplete="off" placeholder="Pick: Short/Mid/Long Term or Retirement">`;
    } else if (entityName === "investments" && col === "category") {
      inputHtml = `<select data-field="${col}">${investmentCategoryChoices(val).map(o => `<option value="${escapeHtml(o.value)}"${o.selected ? " selected" : ""}>${escapeHtml(o.label)}</option>`).join("")}</select>`;
    } else if (entityName === "investments" && col === "return_pct") {
      inputHtml = `<input type="number" step="0.1" min="-50" max="100" data-field="${col}" value="${escapeHtml(val)}" placeholder="Blank = category default">`;
    } else if (entityName === "investments" && col === "lock") {
      inputHtml = `<select data-field="lock">${[["", "Any time"], ["maturity", "No: locked until it matures"], ["ssy", "SSY: half from age 18 for education, the rest at maturity"]].map(([v, l]) => `<option value="${v}"${String(val || "") === v ? " selected" : ""}>${l}</option>`).join("")}</select>`;
    } else if (entityName === "investments" && col === "tax_free") {
      const on = val === true || val === "true" || val === "yes";
      inputHtml = `<select data-field="tax_free"><option value=""${on ? "" : " selected"}>No</option><option value="yes"${on ? " selected" : ""}>Yes</option></select>`;
    } else if (entityName === "investments" && col === "goal_id") {
      // Up to three goals in order: the first is paid first, then what's left goes to the next
      const gs = appData.family_goals || [], picked = String(val == null ? "" : val).split(/[,;|]/).map(x => x.trim()).filter(Boolean);
      const opt = (sel, first) => `<option value="">${first ? "Not set aside" : "— nothing more —"}</option>` + gs.map(g => { const nm = String(g.name || "").trim() || (window.VaultGoals && VaultGoals.nameOf ? VaultGoals.nameOf(g) : "Goal " + g.id); const off = !(g.in_plan === true || g.in_plan === "true"); return `<option value="${escapeHtml(String(g.id))}"${String(sel) === String(g.id) ? " selected" : ""}>${escapeHtml(nm)}${off ? " (not in your plan)" : ""}</option>`; }).join("");
      inputHtml = `<input type="hidden" data-field="goal_id" value="${escapeHtml(picked.join(","))}">
        <div class="goal-picks">${[0, 1, 2].map(i => `<div class="goal-pick" data-goal-step="${i}"${i > 0 && !picked[i - 1] ? " hidden" : ""}><span class="goal-pick-n">${i === 0 ? "First" : "Then, with what's left"}</span><select data-goal-pick="${i}">${opt(picked[i] || "", i === 0)}</select></div>`).join("")}</div>
        ${gs.length ? "" : `<span class="muted small">Add family goals on the Goals tab first.</span>`}`;
    } else if (entityName === "investments" && col === "contrib_until") {
      inputHtml = `<input type="number" min="1990" max="2120" data-field="contrib_until" value="${escapeHtml(val)}" placeholder="blank = as long as you invest">`;
    } else if (entityName === "investments" && col === "expiry") {
      inputHtml = `<input type="text" data-field="expiry" value="${escapeHtml(val)}" placeholder="e.g. 2036">`;
    } else if (entityName === "investments" && col === "owner") {
      inputHtml = `<input type="text" list="dl-inv-owner" data-field="${col}" value="${escapeHtml(val)}" autocomplete="off" placeholder="Pick existing or type new">`;
    } else if (entityName === "real_estate" && col === "owner") {
      inputHtml = `<input type="text" list="dl-re-owner" data-field="${col}" value="${escapeHtml(val)}" autocomplete="off" placeholder="Pick existing or type new">`;
    } else if (col === "date") {
      inputHtml = `<input type="date" data-field="${col}" value="${escapeHtml(val)}">`;
    } else if (col === "amount" || col.endsWith("_amount") || col.endsWith("_lakh") || col === "outstanding" || col === "emi" || col === "monthly" || col === "annual" || col === "annual_contribution") {
      inputHtml = `<input type="number" step="0.01" data-field="${col}" value="${escapeHtml(val)}">`;
    } else {
      inputHtml = `<input type="text" data-field="${col}" value="${escapeHtml(val)}">`;
    }
    const hint = FIELD_HINTS[entityName + "." + col];
    return `
      <div class="form-row">
        <label>${escapeHtml(FIELD_LABELS[entityName + "." + col] || col.replace(/_/g, " "))}</label>
        ${inputHtml}
        ${hint ? `<span class="muted small">${escapeHtml(hint)}</span>` : ""}${entityName === "investments" && col === "lock" ? `<span class="muted small" id="hold-suggest"></span>` : ""}
      </div>
    `;
  }).join("");

  // Holdings: the goals it pays, in order (kept in one field, e.g. "1,3")
  if (entityName === "investments") {
    const hid = $("#modal-body [data-field='goal_id']"), picks = $$("#modal-body [data-goal-pick]");
    const syncGoals = () => {
      const ids = [];
      picks.forEach((sel, i) => {
        const step = sel.closest(".goal-pick");
        const show = i === 0 || !!ids[i - 1];
        if (step) step.hidden = !show;
        if (!show) sel.value = "";
        if (sel.value && !ids.includes(sel.value)) ids.push(sel.value);
        else if (sel.value) sel.value = "";               // the same goal twice: keep it once
      });
      if (hid) hid.value = ids.join(",");
    };
    picks.forEach(sel => sel.addEventListener("change", syncGoals));
  }
  // Holdings: suggested maturity settings from the name (only fills blanks you haven't touched)
  if (entityName === "investments") {
    const nameInp = $("#modal-body [data-field='entity']"), lockSel = $("#modal-body [data-field='lock']"), taxSel = $("#modal-body [data-field='tax_free']"), hintEl = $("#hold-suggest");
    const touched = { lock: !!(row && row.lock), tax_free: !!(row && row.tax_free) };
    if (lockSel) lockSel.addEventListener("change", () => { touched.lock = true; });
    if (taxSel) taxSel.addEventListener("change", () => { touched.tax_free = true; });
    const suggest = () => {
      const sg = holdingSuggestion(nameInp ? nameInp.value : "");
      if (hintEl) hintEl.textContent = sg ? "Suggested: " + sg.hint : "";
      if (!sg) return;
      if (lockSel && !touched.lock) lockSel.value = sg.lock;
      if (taxSel && !touched.tax_free) taxSel.value = sg.tax_free;
    };
    if (nameInp) nameInp.addEventListener("input", suggest);
    suggest();
  }
  // Filter subcategory datalist when category changes
  if (entityName === "transactions") {
    const catInp = $("#modal-body input[data-field='category']");
    const subList = $("#dl-subcategory");
    const refreshSubList = () => {
      const subs = getSubcategories(catInp.value);
      if (subList) subList.innerHTML = subs.map(c => `<option value="${escapeHtml(c)}"></option>`).join("");
    };
    if (catInp) {
      catInp.addEventListener("input", refreshSubList);
      catInp.addEventListener("change", refreshSubList);
    }
  }

  $("#modal").classList.remove("hidden");
  $("#modal-save").onclick = () => {
    const updated = isNew ? { id: nextId(appData[entityName]) } : Object.assign({}, row);
    $$("#modal-body [data-field]").forEach(inp => {
      updated[inp.dataset.field] = inp.value;
    });
    coerceNumeric(entityName, [updated]);
    if (isNew) appData[entityName].push(updated);
    else {
      const idx = appData[entityName].findIndex(r => String(r.id) === String(id));
      if (idx >= 0) appData[entityName][idx] = updated;
    }
    // Auto-register new taxonomy values
    if (entityName === "transactions") {
      let added = false;
      if (updated.category) added |= addToTaxonomy("category", updated.category, "");
      if (updated.subcategory) added |= addToTaxonomy("subcategory", updated.subcategory, updated.category || "");
      if (updated.card) added |= addToTaxonomy("card", updated.card, "");
    }
    // Auto-sync Future segment balances when Investments or Real Estate change
    if (entityName === "investments" || entityName === "real_estate") {
      syncInvestmentBalancesFromHoldings(false);
    }
    saveAll();
    closeModal();
    renderAll();
    toast(isNew ? "Added" : "Updated");
  };
}
function deleteRow(entityName, id) {
  if (!confirm("Delete this row?")) return;
  appData[entityName] = appData[entityName].filter(r => String(r.id) !== String(id));
  saveAll();
  renderAll();
  toast("Deleted");
}
function closeModal() { $("#modal").classList.add("hidden"); }

/* -------------------- Investment categories (Settings) -------------------- */
// Which built-in category or your own category a holding's category text belongs to ("Other" if none)
function holdingCategoryKey(cat) {
  const cc = customCategoryForHolding(cat);
  if (cc) return cc.name;
  const m = HOLDING_CATEGORY_MAP.find(e => e.label !== "Other" && e.invCat.test(String(cat || "").trim()));
  return m ? m.label : "Other";
}
// Choices for a holding's category on the Investments tab (Settings decides the list)
function investmentCategoryChoices(current) {
  const cur = String(current == null ? "" : current).trim();
  const list = [{ value: "", label: "Pick a category" }];
  investmentCategories().forEach(c => {
    if (c.noContrib) return;                              // Real Estate (own tab) and Pension annuity
    const value = c.builtin ? c.key : c.name;
    list.push({ value, label: c.builtin && c.hint && c.key !== "Other" ? `${c.name} (${c.hint})` : c.key === "Other" ? "Other" : c.name });
  });
  if (cur && !list.some(o => sameName(o.value, cur))) {
    const k = holdingCategoryKey(cur);
    list.push({ value: cur, label: `${cur} (counts as ${k === "Other" ? "Other" : k})` });
  }
  const pick = list.find(o => sameName(o.value, cur)) || list[0];
  pick.selected = true;
  return list;
}
function renderInvestmentCategoriesEditor() {
  const el = $("#inv-cat-editor");
  if (!el) return;
  const cats = investmentCategories();
  const holdings = appData.investments || [];
  const rowsFor = (c) => holdings.filter(h => holdingCategoryKey(h.category) === (c.builtin ? c.key : c.name));
  const used = (c) => {
    if (c.key === "Real Estate") { const n = (appData.real_estate || []).length; return n ? `${n} ${n === 1 ? "property" : "properties"}` : "None yet"; }
    if (c.key === "Annuity") return "From PF/NPS";
    const rows = rowsFor(c);
    return rows.length ? `${rows.length} · ${fmtINR(rows.reduce((t, h) => t + Number(h.current_value_lakh || 0) * 1e5, 0))}` : "None yet";
  };
  const num = (field, v, step, ph = "") => `<input type="number" class="num" step="${step}" data-cf="${field}" value="${hasValue(v) ? Number(v) : ""}"${ph ? ` placeholder="${escapeHtml(ph)}"` : ""}>`;
  const taxSel = (v) => `<select data-cf="tax">${INV_TAX_KINDS.map(k => `<option value="${k}"${k === v ? " selected" : ""}>${escapeHtml(INV_TAX_TEXT[k])}</option>`).join("")}</select>`;
  const spendSel = (v) => `<select data-cf="spendable"><option value="yes"${v ? " selected" : ""}>Yes</option><option value="no"${v ? "" : " selected"}>No, locked until 60</option></select>`;
  const row = (c) => `
    <tr data-cat-key="${escapeHtml(c.builtin ? c.key : c.name)}" data-builtin="${c.builtin ? 1 : 0}">
      <td>${c.builtin ? `<b>${escapeHtml(c.name)}</b>` : `<input type="text" data-cf="name" value="${escapeHtml(c.name)}">`}${c.hint ? `<div class="muted small">${escapeHtml(c.hint)}</div>` : ""}</td>
      <td class="muted small">${escapeHtml(used(c))}</td>
      <td>${num("return_pct", c.return_pct, "0.1")}</td>
      <td>${c.builtin ? `<span class="small">${escapeHtml(c.taxText || INV_TAX_TEXT[c.tax] || "")}</span>` : taxSel(c.tax)}</td>
      <td>${c.builtin ? `<span class="small">${c.spendable ? "Yes" : c.key === "Annuity" ? "Pays a pension" : "No, locked until 60"}</span>` : spendSel(c.spendable)}</td>
      <td>${c.noContrib ? `<span class="muted">—</span>` : num("step_up_pct", c.step_up_pct, "0.5")}</td>
      <td>${c.noContrib ? `<span class="muted">—</span>` : num("until", c.until, "1", "When I stop working")}</td>
      <td>${c.builtin ? "" : `<button type="button" class="btn-mini danger" data-cat-del title="Delete this category">×</button>`}</td>
    </tr>`;
  // Holding categories typed on the Investments tab that aren't listed: they count as Other
  const unlisted = {};
  holdings.forEach(h => {
    const t = String(h.category || "").trim();
    if (!t || holdingCategoryKey(t) !== "Other" || /^other( investments)?$/i.test(t)) return;
    const k = t.toLowerCase();
    (unlisted[k] = unlisted[k] || { name: t, n: 0, v: 0 }).n++;
    unlisted[k].v += Number(h.current_value_lakh || 0) * 1e5;
  });
  const un = Object.values(unlisted);
  el.innerHTML = `
    <div class="table-scroll"><table class="data-table inv-cat-table">
      <thead><tr><th>Category</th><th>Holdings</th><th class="num">Default return %</th><th>Tax</th><th>Spend before 60?</th><th class="num">SIP step-up % a year</th><th class="num">Contribute until</th><th></th></tr></thead>
      <tbody>${cats.map(row).join("")}</tbody>
      <tfoot><tr class="inv-cat-add">
        <td><input type="text" data-new="name" placeholder="New category, e.g. PPF"></td>
        <td></td>
        <td><input type="number" class="num" step="0.1" data-new="return_pct" value="8"></td>
        <td>${taxSel("interest").replace('data-cf="tax"', 'data-new="tax"')}</td>
        <td>${spendSel(true).replace('data-cf="spendable"', 'data-new="spendable"')}</td>
        <td><input type="number" class="num" step="0.5" data-new="step_up_pct" value="0"></td>
        <td><input type="number" class="num" step="1" data-new="until" placeholder="When I stop working"></td>
        <td><button type="button" class="btn btn-sm" data-cat-add>+ Add</button></td>
      </tr></tfoot>
    </table></div>
    ${un.length ? `<p class="muted small inv-cat-unlisted">Not listed, so these count as Other: ${un.map(u => `<span>${escapeHtml(u.name)} (${u.n} ${u.n === 1 ? "holding" : "holdings"}, ${fmtINR(u.v)}) <button type="button" class="btn btn-sm" data-cat-adopt="${escapeHtml(u.name)}">Add as a category</button></span>`).join(" ")}</p>` : ""}`;

  const A = () => appData.assumptions || {};
  const commit = (patch, msg) => {
    appData.assumptions = Object.assign({}, A(), patch);
    syncInvestmentBalancesFromHoldings(false);
    saveAll();
    renderAll();
    if (msg) toast(msg);
  };
  const clean = (field, raw) => {
    if (field === "until") {
      if (String(raw).trim() === "") return "";
      const y = Math.round(Number(raw));
      return y >= new Date().getFullYear() && y <= 2150 ? y : null;
    }
    const v = Number(raw);
    return String(raw).trim() !== "" && !isNaN(v) && v >= -50 && v <= 100 ? v : null;
  };
  const addCustom = (c) => {
    const clash = builtinCategoryClash(c.name);
    if (clash) { toast(clash, "warn"); return false; }
    if (customCats().some(x => sameName(x.name, c.name))) { toast(`“${c.name}” is already in the list`, "warn"); return false; }
    commit({ inv_custom_cats: customCats().concat([c]) }, `Added ${c.name}. Pick it as the category of a holding on the Investments tab.`);
    return true;
  };
  el.querySelectorAll("tbody tr[data-cat-key]").forEach(tr => {
    const key = tr.dataset.catKey, builtin = tr.dataset.builtin === "1";
    tr.querySelectorAll("[data-cf]").forEach(inp => inp.addEventListener("change", () => {
      const f = inp.dataset.cf;
      if (builtin) {
        const v = clean(f, inp.value);
        if (v === null) { toast(f === "until" ? "Enter a year from this year on, or leave it blank" : "Enter a number between -50 and 100", "warn"); renderInvestmentCategoriesEditor(); return; }
        const saved = Object.assign({}, A().inv_cat_settings || {});
        saved[key] = Object.assign({}, builtinCatSettings(key), { [f]: v });
        commit({ inv_cat_settings: saved });
        return;
      }
      const list = customCats().map(c => Object.assign({}, c));
      const c = list.find(x => sameName(x.name, key));
      if (!c) return;
      if (f === "name") {
        const name = inp.value.trim();
        const clash = builtinCategoryClash(name);
        if (clash || list.some(x => x !== c && sameName(x.name, name))) { toast(clash || `“${name}” is already in the list`, "warn"); renderInvestmentCategoriesEditor(); return; }
        const old = c.name;
        (appData.investments || []).forEach(h => { if (sameName(h.category, old)) h.category = name; });
        (appData.projection_segments || []).forEach(sg => { if (sg.type === "investment" && sameName(sg.category, old)) { sg.category = name; sg.name = name; } });
        c.name = name;
        commit({ inv_custom_cats: list }, `Renamed ${old} to ${name}, on its holdings too.`);
        return;
      }
      if (f === "tax") c.tax = INV_TAX_KINDS.includes(inp.value) ? inp.value : "interest";
      else if (f === "spendable") c.spendable = inp.value !== "no";
      else {
        const v = clean(f, inp.value);
        if (v === null) { toast(f === "until" ? "Enter a year from this year on, or leave it blank" : "Enter a number between -50 and 100", "warn"); renderInvestmentCategoriesEditor(); return; }
        c[f] = v;
      }
      commit({ inv_custom_cats: list });
    }));
    const del = tr.querySelector("[data-cat-del]");
    if (del) del.addEventListener("click", () => {
      const n = holdings.filter(h => sameName(h.category, key)).length;
      if (!confirm(n ? `${n} ${n === 1 ? "holding uses" : "holdings use"} ${key}. Delete the category? ${n === 1 ? "It" : "They"} will count as Other investments.` : `Delete ${key}?`)) return;
      const gone = (appData.projection_segments || []).filter(sg => sg.type === "investment" && sameName(sg.category, key)).map(sg => String(sg.id));
      appData.projection_segments = (appData.projection_segments || []).filter(sg => !gone.includes(String(sg.id)));
      appData.projection_segment_yearly = (appData.projection_segment_yearly || []).filter(o => !gone.includes(String(o.segment_id)));
      commit({ inv_custom_cats: customCats().filter(c => !sameName(c.name, key)) }, `Deleted ${key}.`);
    });
  });
  const addBtn = el.querySelector("[data-cat-add]");
  const nameIn = el.querySelector('[data-new="name"]'), taxIn = el.querySelector('[data-new="tax"]');
  let taxTouched = false;
  if (taxIn) taxIn.addEventListener("change", () => { taxTouched = true; });
  if (nameIn) nameIn.addEventListener("input", () => { if (!taxTouched && taxIn) taxIn.value = guessTaxKind(nameIn.value); });
  if (addBtn) addBtn.addEventListener("click", () => {
    const get = (k) => el.querySelector(`[data-new="${k}"]`).value;
    const ret = clean("return_pct", get("return_pct")), step = clean("step_up_pct", get("step_up_pct")), until = clean("until", get("until"));
    if (ret === null || step === null || until === null) { toast("Check the numbers: returns and step-up between -50 and 100, and a year from this year on", "warn"); return; }
    addCustom({ name: get("name").trim(), return_pct: ret, tax: get("tax"), spendable: get("spendable") !== "no", step_up_pct: step, until });
  });
  el.querySelectorAll("[data-cat-adopt]").forEach(b => b.addEventListener("click", () => {
    const name = b.dataset.catAdopt;
    addCustom({ name, return_pct: 8, tax: guessTaxKind(name), spendable: !/\b(ppf|ssy|sukanya)\b/i.test(name), step_up_pct: 0, until: "" });
  }));
}

/* -------------------- Taxonomy editor (Settings) -------------------- */
function renderTaxonomyEditor() {
  const container = $("#taxonomy-editor");
  if (!container) return;
  const items = appData.taxonomy || [];

  const groupHtml = (type, label) => {
    const list = items.filter(t => t.type === type).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    return `
      <div class="tax-group">
        <div class="tax-group-head">
          <h4>${label} <span class="muted small">(${list.length})</span></h4>
          <div class="tax-add-row">
            <input type="text" class="tax-add-name" placeholder="New ${type}…">
            ${type === "subcategory" ? `<input type="text" class="tax-add-parent" placeholder="Parent category">` : ""}
            <button class="btn btn-sm" data-tax-add="${type}">+ Add</button>
          </div>
        </div>
        <div class="tax-pills" data-tax-list="${type}">
          ${list.length === 0 ? '<span class="muted small">No entries yet.</span>' : list.map(t => `
            <span class="tax-pill" data-tax-id="${t.id}">
              <input type="text" class="tax-pill-name" value="${escapeHtml(t.name)}" data-field="name">
              ${type === "subcategory" ? `<input type="text" class="tax-pill-parent" value="${escapeHtml(t.parent || '')}" data-field="parent" placeholder="parent">` : ""}
              <button class="btn-mini danger" data-tax-del="${t.id}" title="Delete">×</button>
            </span>
          `).join("")}
        </div>
      </div>
    `;
  };

  container.innerHTML =
    groupHtml("category", "Categories") +
    groupHtml("subcategory", "Subcategories") +
    groupHtml("card", "Cards / Sources");

  // Add new
  container.querySelectorAll("[data-tax-add]").forEach(btn => {
    btn.onclick = () => {
      const type = btn.dataset.taxAdd;
      const group = btn.closest(".tax-group");
      const nameInput = group.querySelector(".tax-add-name");
      const parentInput = group.querySelector(".tax-add-parent");
      const name = (nameInput.value || "").trim();
      const parent = (parentInput?.value || "").trim();
      if (!name) { toast("Name required", "warn"); return; }
      const added = addToTaxonomy(type, name, parent);
      if (!added) { toast("Already exists", "warn"); return; }
      saveAll();
      nameInput.value = ""; if (parentInput) parentInput.value = "";
      renderTaxonomyEditor();
      toast("Added " + name);
    };
  });

  // Delete
  container.querySelectorAll("[data-tax-del]").forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.taxDel;
      const entry = appData.taxonomy.find(t => String(t.id) === String(id));
      if (!confirm("Delete " + (entry?.name || "entry") + "?")) return;
      appData.taxonomy = appData.taxonomy.filter(t => String(t.id) !== String(id));
      saveAll();
      renderTaxonomyEditor();
      toast("Deleted");
    };
  });

  // Inline edit
  container.querySelectorAll(".tax-pill input").forEach(inp => {
    inp.addEventListener("change", () => {
      const pill = inp.closest(".tax-pill");
      const id = pill.dataset.taxId;
      const entry = appData.taxonomy.find(t => String(t.id) === String(id));
      if (!entry) return;
      entry[inp.dataset.field] = inp.value;
      saveAll();
      toast("Updated");
    });
  });
}

/* -------------------- PDF Statement Parsers -------------------- */
async function extractPdfText(file) {
  if (typeof pdfjsLib === "undefined") {
    throw new Error("pdf.js library not loaded — check internet connection (CDN) or download to lib/");
  }
  const buf = await file.arrayBuffer();
  // Try with worker; if that fails, disable worker and retry (works on file://)
  let pdf;
  try {
    pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  } catch (e) {
    console.warn("pdf.js worker failed, retrying without worker:", e.message);
    pdfjsLib.GlobalWorkerOptions.workerSrc = null;
    pdf = await pdfjsLib.getDocument({ data: buf, disableWorker: true }).promise;
  }
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(it => it.str).join(" ") + "\n";
  }
  return { text, pages: pdf.numPages };
}

function detectPdfFormat(text) {
  // Be permissive — sample many keywords
  if (/ICICI\s*Bank|Emeralde|icici\s*Bank/i.test(text)) return "ICICI";
  if (/SBI\s*Card|SBICPSL|sbicard\.com|SBI\s*CARD|CASHB.CK\s*SBI/i.test(text)) return "SBI";
  if (/Axis\s*Bank|AXIS\s*BANK|Airtel\s*Axis|axisbank\.com/i.test(text)) return "Axis";
  return null;
}

async function parsePdf(file) {
  $("#pdf-status").textContent = "Reading PDF…";
  $("#pdf-preview").innerHTML = "";
  try {
    const { text, pages } = await extractPdfText(file);
    if (!text || text.length < 100) {
      $("#pdf-status").innerHTML = `<span class="negative">PDF text empty or too short (${text.length} chars). The PDF may be scanned/image-based. Try a different copy or use Generic CSV Upload below.</span>`;
      showRawTextPreview(text);
      return;
    }
    const fmt = detectPdfFormat(text);
    if (!fmt) {
      $("#pdf-status").innerHTML = `<span class="negative">Unrecognized PDF format. Supported: ICICI, SBI, Axis. See raw extract below — share with us if you want this format added.</span>`;
      showRawTextPreview(text);
      return;
    }
    let txns;
    if (fmt === "ICICI") txns = extractICICITransactions(text);
    else if (fmt === "SBI") txns = extractSBITransactions(text);
    else if (fmt === "Axis") txns = extractAxisTransactions(text);

    if (!txns || !txns.length) {
      $("#pdf-status").innerHTML = `<span class="negative">${fmt} PDF detected (${pages} pages, ${text.length} chars) but no transactions extracted. Format may have changed. Raw extract below.</span>`;
      showRawTextPreview(text);
      return;
    }
    txns.forEach(t => {
      const matched = MERCHANT_RULES.find(r => r.match.test(t.merchant));
      if (matched) { t.category = matched.cat; t.subcategory = matched.sub; if (matched.note) t.notes = matched.note; }
      else { t.category = "Uncategorized"; }
    });
    txns.forEach(t => {
      if (/POLICYBAZAAR/i.test(t.merchant) && t.amount > 15000) {
        t.category = "Investment"; t.subcategory = "ULIP"; t.notes = "Large PolicyBazaar - likely ULIP";
      }
    });
    renderPdfPreview(txns, fmt);
    $("#pdf-status").innerHTML = `<span class="positive">Detected <b>${fmt}</b> statement (${pages} pages). Parsed ${txns.length} transactions. Review below, then click Import.</span>`;
  } catch (e) {
    console.error("PDF parse error:", e);
    $("#pdf-status").innerHTML = `<span class="negative">Parse failed: ${escapeHtml(e.message)}. Check browser console (F12) for details.</span>`;
  }
}

function showRawTextPreview(text) {
  const full = text || "";
  // Find the transactions section if possible
  const txnMarkers = /TRANSACTIONS FOR|Transaction Details|DATE\s+TRANSACTION/i;
  const idx = full.search(txnMarkers);
  const startIdx = idx > 0 ? Math.max(0, idx - 50) : 0;
  const snippet = full.substring(startIdx, startIdx + 3500);
  $("#pdf-preview").innerHTML = `
    <details open>
      <summary class="muted small" style="cursor:pointer;margin-top:10px">Show raw extracted text (${full.length} chars total — showing ${snippet.length} from offset ${startIdx})</summary>
      <pre style="background:var(--bg-elev);padding:10px;border-radius:6px;font-size:11px;overflow:auto;max-height:400px;white-space:pre-wrap;word-break:break-all">${escapeHtml(snippet)}</pre>
    </details>
  `;
}

function extractICICITransactions(text) {
  const txns = [];
  const flat = text.replace(/\s+/g, " ");
  const pattern = /(\d{2}\/\d{2}\/\d{4})\s+(\d{8,})\s+(.+?)\s+(\d+)\s+([\d,]+\.\d{2})(\s+CR)?(?=\s+\d{2}\/\d{2}\/\d{4}|\s+#\s+International|\s+Page|\s*$)/g;
  let m;
  while ((m = pattern.exec(flat)) !== null) {
    const [, date, , merchant, , amountStr, isCR] = m;
    const amt = Number(amountStr.replace(/,/g, ""));
    if (/BBPS Payment received|Payment received/i.test(merchant)) continue;
    const [d, mo, y] = date.split("/");
    txns.push({
      date: `${y}-${mo}-${d}`,
      merchant: merchant.trim(),
      amount: isCR ? -amt : amt,
      category: "Uncategorized", subcategory: "",
      card: "ICICI", source_statement: "ICICI PDF Import", notes: ""
    });
  }
  return txns;
}

const MONTH_MAP = { Jan:"01",Feb:"02",Mar:"03",Apr:"04",May:"05",Jun:"06",Jul:"07",Aug:"08",Sep:"09",Oct:"10",Nov:"11",Dec:"12" };

function extractSBITransactions(text) {
  // Position-based extraction: locate each date anchor, then find the nearest
  // amount+D/C marker within the next date's window. Everything between is merchant.
  const txns = [];
  const flat = text.replace(/\s+/g, " ");

  // 1) Find all DD MMM YY anchors
  const datePattern = /(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{2})\b/g;
  const dateMatches = [];
  let dm;
  while ((dm = datePattern.exec(flat)) !== null) {
    // Skip dates with 4-digit-looking year follow-up (e.g. "18 May 2026" has year 26 + "26" later)
    const after = flat.charAt(datePattern.lastIndex);
    if (after && /\d/.test(after)) continue; // year part of a 4-digit year
    dateMatches.push({
      pos: dm.index,
      end: datePattern.lastIndex,
      dd: dm[1], mon: dm[2], yy: dm[3]
    });
  }

  const HEADER_NOISE = /TRANSACTIONS FOR|GSTIN|Statement Period|Outstanding|Important|Date Amount|CASHBACK|CKYC|For Statement|HSN Code|Authorized Signatory|Name\s+[A-Z]{3,}|to\b/i;

  // 2) For each date anchor, find amount+D/C in the segment up to next anchor
  for (let i = 0; i < dateMatches.length; i++) {
    const d = dateMatches[i];
    const nextStart = i + 1 < dateMatches.length ? dateMatches[i + 1].pos : flat.length;
    const segment = flat.substring(d.end, nextStart);

    // Find FIRST amount + D/C in segment
    const amtMatch = segment.match(/([\d,]+\.\d{2})\s+([DC])(?:\s|$)/);
    if (!amtMatch) continue;

    let merchant = segment.substring(0, amtMatch.index).trim();
    if (!merchant || merchant.length < 3) continue;
    if (HEADER_NOISE.test(merchant)) continue;
    if (/^[\d.,\s]+$/.test(merchant)) continue;
    // Strip a leading "to" if date was inside "Statement Period: 19 Apr 26 to 18 May 26"
    if (/^to\s+/i.test(merchant)) continue;

    const amt = Number(amtMatch[1].replace(/,/g, ""));
    const dc = amtMatch[2];
    const year = "20" + d.yy;
    const month = MONTH_MAP[d.mon];
    const day = String(d.dd).padStart(2, "0");
    txns.push({
      date: `${year}-${month}-${day}`,
      merchant,
      amount: dc === "C" ? -amt : amt,
      category: "Uncategorized", subcategory: "",
      card: "SBI Cashback", source_statement: "SBI PDF Import", notes: ""
    });
  }
  return txns;
}

function extractAxisTransactions(text) {
  // Axis format: "DD/MM/YYYY <MERCHANT> [CATEGORY] <AMOUNT> Dr/Cr"
  // Example: "15/06/2025 AIRTEL PAYMENTS BANK L,GURGAON UTILITIES 1,412.46 Dr"
  const txns = [];
  const flat = text.replace(/\s+/g, " ");
  const pattern = /(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s+(Dr|Cr)(?=\s|$)/g;
  let m;
  while ((m = pattern.exec(flat)) !== null) {
    const [, date, merchant, amountStr, dc] = m;
    const amt = Number(amountStr.replace(/,/g, ""));
    if (!merchant || merchant.length < 3) continue;
    // Skip noise/headers
    if (/Total Payment|Minimum Payment|Statement Period|Previous Balance|Account Summary|Cashback|Card No|Page \d|TRANSACTIONS FOR|Name\s+[A-Z]{3,}/i.test(merchant)) continue;
    // Split merchant + category — category is often last word(s) all-caps with dashes
    let merchantClean = merchant.trim();
    const catMatch = merchantClean.match(/\s+([A-Z][A-Z &/-]{4,})$/);
    let categoryHint = "";
    if (catMatch) {
      categoryHint = catMatch[1].trim();
      merchantClean = merchantClean.replace(/\s+[A-Z][A-Z &/-]{4,}$/, "").trim();
    }
    const [d, mo, y] = date.split("/");
    txns.push({
      date: `${y}-${mo}-${d}`,
      merchant: merchantClean,
      amount: dc === "Cr" ? -amt : amt,
      category: "Uncategorized", subcategory: categoryHint,
      card: "Axis Airtel", source_statement: "Axis PDF Import", notes: ""
    });
  }
  return txns;
}
let pendingPdfTxns = [];
function renderPdfPreview(txns, bankFmt) {
  pendingPdfTxns = txns;
  const html = `
    <div class="muted small" style="margin:6px 0">Source: ${bankFmt || 'PDF'} · ${txns.length} txn(s) · Net: ${fmtINR(txns.reduce((s,t) => s + Number(t.amount), 0))}</div>
    <div class="txn-preview">
      <table class="data-table">
        <thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th>Card</th><th class="num">Amount</th></tr></thead>
        <tbody>
          ${txns.map(t => `
            <tr>
              <td>${escapeHtml(t.date)}</td>
              <td>${escapeHtml(t.merchant)}</td>
              <td>${escapeHtml(t.category)}${t.subcategory ? ' / ' + escapeHtml(t.subcategory) : ''}</td>
              <td>${escapeHtml(t.card)}</td>
              <td class="num">${fmtINR(t.amount)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
    <div class="row" style="margin-top:12px">
      <button class="btn primary" id="btn-pdf-import">Import ${txns.length} Transactions</button>
      <button class="btn" id="btn-pdf-cancel">Cancel</button>
    </div>
  `;
  $("#pdf-preview").innerHTML = html;
  $("#btn-pdf-import").onclick = () => {
    let added = 0;
    pendingPdfTxns.forEach(t => {
      const exists = appData.transactions.some(e => e.date === t.date && e.merchant === t.merchant && Number(e.amount) === Number(t.amount));
      if (exists) return;
      t.id = nextId(appData.transactions);
      appData.transactions.push(t);
      added++;
    });
    saveAll();
    pendingPdfTxns = [];
    $("#pdf-preview").innerHTML = "";
    $("#pdf-status").innerHTML = `<span class="positive">Imported ${added} new transactions (skipped ${txns.length - added} duplicates).</span>`;
    renderAll();
  };
  $("#btn-pdf-cancel").onclick = () => {
    pendingPdfTxns = [];
    $("#pdf-preview").innerHTML = "";
    $("#pdf-status").textContent = "Cancelled.";
  };
}

/* -------------------- Generic CSV / Bank CSV Upload -------------------- */
function handleGenericCsvUpload(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const rows = parseCSV(e.target.result);
    if (!rows.length) { $("#csv-status").textContent = "Empty file."; return; }
    let added = 0;
    rows.forEach(r => {
      if (!r.date || !r.merchant || r.amount === undefined) return;
      const newRow = {
        id: nextId(appData.transactions),
        date: r.date,
        merchant: r.merchant,
        amount: Number(String(r.amount).replace(/,/g,'')),
        category: r.category || "Uncategorized",
        subcategory: r.subcategory || "",
        card: r.card || "Manual",
        source_statement: r.source_statement || file.name,
        notes: r.notes || ""
      };
      // Auto-categorize if missing
      if (newRow.category === "Uncategorized") {
        const m = MERCHANT_RULES.find(rl => rl.match.test(newRow.merchant));
        if (m) { newRow.category = m.cat; newRow.subcategory = m.sub; }
      }
      appData.transactions.push(newRow);
      added++;
    });
    saveAll();
    $("#csv-status").innerHTML = `<span class="positive">Imported ${added} transactions from ${escapeHtml(file.name)}.</span>`;
    renderAll();
  };
  reader.readAsText(file);
}
function handleBankCsvUpload(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const rows = parseCSV(e.target.result);
    if (!rows.length) { $("#bank-status").textContent = "Empty file."; return; }
    let added = 0;
    rows.forEach(r => {
      const debit = Number(String(r.debit || "0").replace(/,/g,'')) || 0;
      const credit = Number(String(r.credit || "0").replace(/,/g,'')) || 0;
      const amt = debit > 0 ? debit : -credit;
      if (!r.date || (debit === 0 && credit === 0)) return;
      const merchant = r.description || r.narration || r.merchant || "Bank Txn";
      const newRow = {
        id: nextId(appData.transactions),
        date: r.date,
        merchant,
        amount: amt,
        category: "Uncategorized",
        subcategory: "",
        card: "Bank",
        source_statement: file.name,
        notes: ""
      };
      const m = MERCHANT_RULES.find(rl => rl.match.test(merchant));
      if (m) { newRow.category = m.cat; newRow.subcategory = m.sub; }
      appData.transactions.push(newRow);
      added++;
    });
    saveAll();
    $("#bank-status").innerHTML = `<span class="positive">Imported ${added} entries from ${escapeHtml(file.name)}.</span>`;
    renderAll();
  };
  reader.readAsText(file);
}

/* -------------------- Bulk Import -------------------- */
function handleBulkImport(files) {
  let imported = 0;
  let done = 0;
  Array.from(files).forEach(file => {
    const name = file.name.replace(/\.csv$/i, "");
    if (!SEED_FILES[name]) {
      done++; checkDone();
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const rows = parseCSV(e.target.result);
      coerceNumeric(name, rows);
      appData[name] = rows;
      imported++;
      done++;
      checkDone();
    };
    reader.readAsText(file);
  });
  function checkDone() {
    if (done === files.length) {
      saveAll();
      renderAll();
      $("#bulk-status").innerHTML = `<span class="positive">Loaded ${imported} CSV file(s).</span>`;
    }
  }
}

/* -------------------- Wire UI -------------------- */
function wireUI() {
  // Settings-only global buttons (Import/Export CSVs moved out of topbar)
  const wireSafe = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  wireSafe("#btn-export-all", () => {
    Object.keys(CSV_SCHEMAS).forEach(name => exportTable(name));
  });
  // "Import All CSVs" is now a label wrapping the hidden file input — clicking the label opens the picker.
  // Legacy alias if present anywhere:
  wireSafe("#btn-export-all-2", () => Object.keys(CSV_SCHEMAS).forEach(name => exportTable(name)));
  wireSafe("#btn-load-seed", loadSeed);
  wireSafe("#btn-add-income-received", () => openEditModal("income_received", null, { date: new Date().toISOString().slice(0, 10), source: "Salary" }));
  // Welcome-card actions
  wireSafe("#btn-welcome-seed", () => { loadSeed(); });
  wireSafe("#btn-welcome-import", () => {
    // Jump to Settings tab → bulk import
    const settingsBtn = document.querySelector('.nav-item[data-tab="settings"]');
    if (settingsBtn) settingsBtn.click();
    setTimeout(() => $("#bulk-import")?.click(), 200);
  });
  wireSafe("#btn-welcome-manual", () => {
    // Jump to Expenses tab so user can start adding transactions
    const expBtn = document.querySelector('.nav-item[data-tab="expenses"]');
    if (expBtn) expBtn.click();
  });
  wireSafe("#btn-clear-data", () => {
    const inCloud = window.VaultCloud && VaultCloud.mode() === "cloud";
    if (!confirm(inCloud ? "Delete ALL your data from your account? This cannot be undone." : "Clear the sample data?")) return;
    resetAppData();
    saveAll();          // removes every row from your account
    renderAll();
    toast(inCloud ? "All your data was deleted from your account." : "Cleared.");
  });

  // Per-table import/export
  ["investments","loans","real-estate","transactions","planned","projections","projection-segments"].forEach(short => {
    const map = { "real-estate": "real_estate", "planned": "planned_budget", "projections": "future_projections", "projection-segments": "projection_segments" };
    const name = map[short] || short;
    const btn = $("#btn-export-" + short);
    if (btn) btn.onclick = () => exportTable(name);
    const imp = $("#import-" + short);
    if (imp) imp.onchange = e => { if (e.target.files[0]) importTable(name, e.target.files[0]); };
  });

  // + Add buttons (null-safe)
  const wire = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  wire("#btn-add-investment", () => openEditModal("investments", null));
  wireInvestmentSearch();
  wire("#btn-add-savings", () => openEditModal("investments", null, { entity: "Savings Account", category: "Savings", term: "Short Term" }));
  wire("#btn-add-loan", () => openEditModal("loans", null));
  wire("#btn-add-property", () => openEditModal("real_estate", null));
  wire("#btn-add-txn", () => openEditModal("transactions", null));
  wire("#btn-edit-plan", () => openPlanEditor());
  wire("#btn-add-proj", () => openEditModal("future_projections", null));
  wire("#btn-add-goal", () => openEditModal("goals", null));

  // Income tab buttons
  wire("#btn-add-income", () => {
    addCashFlowItem("income", "New Income");
    renderIncome();
    toast("Income source added — fill in monthly or annual amount");
  });
  wire("#btn-load-sample-income", () => {
    if (window.EMBEDDED_SEED?.projection_segments) {
      const rows = parseCSV(window.EMBEDDED_SEED.projection_segments);
      coerceNumeric("projection_segments", rows);
      const incomeRows = rows.filter(r => r.type === "income");
      incomeRows.forEach(r => {
        if (!appData.projection_segments.some(s => s.name === r.name && s.type === "income")) {
          r.id = nextId(appData.projection_segments);
          appData.projection_segments.push(r);
        }
      });
      saveAll();
      renderIncome();
      toast(`Loaded ${incomeRows.length} sample income sources`);
    }
  });

  // Planned Expenses tab buttons
  wire("#btn-add-planned-expense", openExpenseAddPanel);
  wire("#btn-apply-exp-structure", applyStandardExpenseStructure);

  // Net Worth snapshots (Dashboard)
  wire("#btn-take-snapshot", () => {
    const nw = takeNetWorthSnapshot(true);
    if (!nw) { toast("Nothing to snapshot yet — add some investments or loans first.", "warn"); return; }
    renderNetWorthHistory();
    toast(`Snapshot saved: ${fmtINR(nw.netWorth)}`);
  });
  wire("#btn-clear-snapshots", () => {
    if (!confirm("Delete ALL net-worth snapshots? Your historical chart will reset.")) return;
    appData.nw_snapshots = [];
    saveAll();
    renderNetWorthHistory();
    toast("Snapshots cleared.");
  });

  // Sync Investment balances from Investments + Real Estate tabs
  wire("#btn-sync-investments", () => {
    const result = syncInvestmentBalancesFromHoldings();
    renderProjections();
    toast(`Synced balances + contributions for ${result.updated} investment categor${result.updated === 1 ? 'y' : 'ies'} from holdings + Real Estate`);
  });
  const goalsImp = $("#import-goals");
  if (goalsImp) goalsImp.onchange = e => { if (e.target.files[0]) importTable("goals", e.target.files[0]); };
  wire("#btn-export-goals", () => exportTable("goals"));

  // Modal
  $("#modal-close").onclick = closeModal;
  $("#modal-cancel").onclick = closeModal;
  $("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });

  // Expenses controls
  $("#exp-view-mode").onchange = renderExpenses;
  $("#exp-period").onchange = renderExpenses;

  // Planned vs Actual controls
  $("#pa-period").onchange = renderPlannedActual;
  const paMode = $("#pa-view-mode");
  if (paMode) paMode.onchange = renderPlannedActual;

  // Statement uploads
  $("#upload-icici-pdf").onchange = e => { if (e.target.files[0]) parsePdf(e.target.files[0]); };
  $("#upload-generic-csv").onchange = e => { if (e.target.files[0]) handleGenericCsvUpload(e.target.files[0]); };
  $("#upload-bank-csv").onchange = e => { if (e.target.files[0]) handleBankCsvUpload(e.target.files[0]); };

  // Bulk import
  $("#bulk-import").onchange = e => { if (e.target.files.length) handleBulkImport(e.target.files); };

  // Projections
  const getNum = (sel, fallback) => {
    const el = $(sel);
    return el ? (Number(el.value) || fallback) : fallback;
  };
  wire("#btn-run-projection", () => {
    appData.assumptions = Object.assign({}, appData.assumptions, {
      return_pct: getNum("#assump-return", 8),
      inflation_pct: getNum("#assump-inflation", 6),
      annual_expense: getNum("#assump-expense", 2700000),
      years: getNum("#assump-years", 40),
      rebalance_year: getNum("#assump-rebalance-year", 2049),
      nps_unlock_year: getNum("#assump-nps-unlock-year", 2049),
      nps_annuity_pct: (() => { const el = $("#assump-nps-annuity-pct"); return el && el.value !== "" && !isNaN(Number(el.value)) ? Number(el.value) : 40; })(),
      birth_year: (() => { const v = getNum("#assump-birth-year", 0); return v >= 1900 && v <= new Date().getFullYear() ? v : ""; })(),
      leftover: ($("#assump-leftover") || {}).value === "savings" ? "savings" : "spent"
    });
    appData.future_projections = computeProjection();
    saveAll();
    renderProjections();
    toast("Projection recomputed with milestones applied.");
  });
  wire("#btn-unlock-all-years", () => {
    if (!confirm("Clear all manual year-cell locks in the projection table?")) return;
    (appData.future_projections || []).forEach(r => { r.locked = ""; });
    saveAll();
    renderProjections();
    toast("All year locks cleared. Projection now fully computed from segments.");
  });
  const realToggle = $("#real-return-toggle");
  if (realToggle) realToggle.addEventListener("change", () => {
    renderProjections();
    toast(realToggle.checked ? "Showing in today's purchasing power" : "Showing nominal ₹");
  });
  wire("#btn-run-monte-carlo", () => {
    const btn = $("#btn-run-monte-carlo");
    if (btn) btn.disabled = true;
    setTimeout(() => {
      try { renderMonteCarlo(); } finally { if (btn) btn.disabled = false; }
    }, 30);
    toast("Running 200 simulations…");
  });
}

function openPlanEditor() {
  // Edit planned budget in a table
  $("#modal-title").textContent = "Edit Planned Budget";
  const items = appData.planned_budget;
  const html = `
    <table class="data-table">
      <thead><tr><th>Category</th><th>Subcategory</th><th class="num">Monthly ₹</th><th class="num">Annual ₹</th><th>Mode</th><th></th></tr></thead>
      <tbody id="plan-rows">
        ${items.map((p, idx) => `
          <tr>
            <td><input type="text" data-idx="${idx}" data-field="category" value="${escapeHtml(p.category || '')}"></td>
            <td><input type="text" data-idx="${idx}" data-field="subcategory" value="${escapeHtml(p.subcategory || '')}"></td>
            <td><input type="number" data-idx="${idx}" data-field="monthly" value="${p.monthly || 0}"></td>
            <td><input type="number" data-idx="${idx}" data-field="annual" value="${p.annual || 0}"></td>
            <td><input type="text" data-idx="${idx}" data-field="payment_mode" value="${escapeHtml(p.payment_mode || '')}"></td>
            <td><button class="btn-mini danger" data-del="${idx}">×</button></td>
          </tr>
        `).join("")}
      </tbody>
    </table>
    <button class="btn" id="plan-add-row" style="margin-top:10px">+ Add Row</button>
  `;
  $("#modal-body").innerHTML = html;
  $("#modal").classList.remove("hidden");
  $("#plan-add-row").onclick = () => {
    appData.planned_budget.push({ id: nextId(appData.planned_budget), category: "", subcategory: "", monthly: 0, annual: 0, payment_mode: "", notes: "" });
    openPlanEditor();
  };
  $$("#plan-rows [data-del]").forEach(b => b.onclick = () => {
    appData.planned_budget.splice(Number(b.dataset.del), 1);
    openPlanEditor();
  });
  $("#modal-save").onclick = () => {
    $$("#plan-rows input").forEach(inp => {
      const idx = Number(inp.dataset.idx);
      const field = inp.dataset.field;
      let v = inp.value;
      if (field === "monthly" || field === "annual") v = Number(v) || 0;
      if (appData.planned_budget[idx]) appData.planned_budget[idx][field] = v;
    });
    // Auto-fill annual from monthly if blank
    appData.planned_budget.forEach(p => {
      if (!p.annual && p.monthly) p.annual = Number(p.monthly) * 12;
    });
    saveAll();
    closeModal();
    renderAll();
    toast("Plan saved.");
  };
}

/* -------------------- Init -------------------- */
function init() {
  initTheme();
  initTabs();
  initDrawer();
  wireUI();
  updateTopbarTitle("dashboard");
  // Shows the sign-in screen; your data loads from Firebase after Google sign-in,
  // or "Try with sample data" fills the page without saving anything.
  if (window.VaultCloud) VaultCloud.start();
  else onVaultDataReady();
}

// Called once data is in place (after sign-in, or when sample data starts)
function onVaultDataReady() {
  // Built-in investment categories take over the return, step-up and stop year their Future rows use today
  let seeded = false, moved = [];
  try { seeded = ensureInvestmentCategorySettings(); } catch (e) { console.warn("categories:", e); }
  // Contributions saved on the Future tab before move onto the holdings
  try { moved = moveSavedContributionsToHoldings(); } catch (e) { console.warn("contributions:", e); }
  // Bring Future rows up to date from holdings first, so this month's snapshot uses the right net worth
  try { autoSyncSegmentBalances(); } catch (e) { console.warn("sync before snapshot failed:", e); }
  if (seeded || moved.length) saveAll();
  if (moved.length) setTimeout(() => toast(`Your yearly contributions are now on your holdings (Annual Contrib): ${moved.join(", ")}. Your plan is the same.`), 600);
  takeNetWorthSnapshot(false);   // auto-snapshot net worth once per month (skips if no data)
  renderAll();                   // empty state shows a welcome card with an opt-in to load sample data
}
document.addEventListener("DOMContentLoaded", init);
