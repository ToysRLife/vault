/* Simple mode — one screen, one talk box.
 *
 * Type or say what happened in plain English ("spent 500 on vegetables",
 * "home loan left is 18 lakh"). Simple rules turn the sentence into a change,
 * shown on a check card; nothing is saved until "Yes, save it", and every save
 * can be undone. Everything runs in the browser — no AI, no server.
 *
 * Uses app.js globals: appData, saveAll, nextId, escapeHtml, isSavingsCategory,
 * syncInvestmentBalancesFromHoldings, addToTaxonomy, totalAssets,
 * totalLiabilities, effectiveAnnual, isAppDataEmpty, loadSeed, renderAll.
 */
(function () {
  "use strict";

  const MODE_KEY = "vault_mode";
  const UNDO_KEYS = ["investments", "loans", "real_estate", "transactions", "income_received", "projection_segments", "taxonomy", "activity_log"];
  const S = { view: "home", plan: null, listening: false, transcript: "", rec: null, voiceError: "", cancelled: false, undo: null, toastTimer: null };
  let root = null;

  /* ---------------- formatting ---------------- */
  const esc = (s) => escapeHtml(s);
  function money(n) {
    const a = Math.abs(Number(n) || 0);
    let s;
    if (a >= 1e7) s = +(a / 1e7).toFixed(2) + " crore";
    else if (a >= 1e5) s = +(a / 1e5).toFixed(2) + " lakh";
    else s = Math.round(a).toLocaleString("en-IN");
    return "₹" + s;
  }
  const lakhToRs = (v) => Math.round(Number(v || 0) * 100000);
  const rsToLakh = (r) => Math.round(r) / 100000;
  const pad2 = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  const thisMonth = () => isoDate(new Date()).slice(0, 7);
  function lastMonth() { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return isoDate(d).slice(0, 7); }
  function ym(dateStr) {
    const s = String(dateStr || "");
    if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
    const d = new Date(s);
    return isNaN(d) ? "" : isoDate(d).slice(0, 7);
  }
  function dayFrom(t) {
    const d = new Date();
    if (/day before yesterday/.test(t)) d.setDate(d.getDate() - 2);
    else if (/\byesterday\b/.test(t)) d.setDate(d.getDate() - 1);
    return d;
  }
  function whenLabel(d) {
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (isoDate(d) === isoDate(new Date())) return "Today";
    if (isoDate(d) === isoDate(y)) return "Yesterday";
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  }
  const titleCase = (s) => String(s).replace(/\b[a-z]/g, (c) => c.toUpperCase());

  /* ---------------- reading amounts ---------------- */
  const UNIT = { crore: 1e7, crores: 1e7, cr: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, k: 1e3, thousand: 1e3, hundred: 100 };
  // "500", "1,25,000", "10k", "1.5 lakh", "1 lakh 25 thousand", "2 crore"
  function parseAmount(t) {
    const s = t.replace(/(\d),(?=\d)/g, "$1");
    const re = /(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|k|thousand|hundred)?\b/g;
    let m, total = null, lastEnd = 0, lastUnit = Infinity;
    while ((m = re.exec(s))) {
      const mult = m[2] ? UNIT[m[2]] : 1;
      const val = parseFloat(m[1]) * mult;
      if (total === null) { total = val; lastEnd = re.lastIndex; lastUnit = mult; continue; }
      if (/^\s*(and\s*)?$/.test(s.slice(lastEnd, m.index)) && mult < lastUnit) {
        total += val; lastEnd = re.lastIndex; lastUnit = mult;
      } else break;
    }
    return total === null ? null : Math.round(total);
  }

  const WEIGHTS = /(\d+(?:\.\d+)?)\s*(kgs?|kilograms?|g|gm|gms|grams?|gr|grm|grms|tolas?|units?)\b/g;
  const stripWeights = (t) => t.replace(WEIGHTS, " ");
  const gtxt = (g) => (+Number(g).toFixed(3)).toLocaleString("en-IN") + " g";
  const GOLD = () => window.VaultGold || null;

  /* ---------------- words the rules look for ---------------- */
  const QUESTION = /\?\s*$|^(how|what|show|tell me|do i|am i|did i|can i|could i|which|when|where)\b/;
  const SPEND = /\b(spent|spend|paid|pay|bought|buy|gave|give|bill|cost|expense|purchased|ordered)\b/;
  const EARN = /\b(salary|got|received|receive|came|come|earned|bonus|income|credited|refund|interest|dividend)\b/;
  const ADD = /\b(put|invested|invest|added|add|deposited|deposit|bought|buy|paid|transferred|sip)\b/;
  const ADD_STRICT = /\b(put|invested|added|deposited|transferred)\b/;
  const SETV = /\b(is|are|now|worth|became|balance|total|has|have|left|value)\b/;
  const PLAN = /\b(per month|a month|monthly|every month|each month|per year|a year|yearly|every year|annually|per annum)\b/;
  const YEARLY = /\b(per year|a year|yearly|every year|annually|per annum)\b/;
  const SAVINGS_WORDS = /\b(savings?|bank balance|bank account|in (my |the )?bank|account balance)\b/;
  const PROPERTY_WORDS = /\b(house|home|flat|apartment|plot|land|property|villa|shop)\b/;
  const LOAN_TYPES = /\b(home|house|housing|personal|car|vehicle|bike|education|student|gold|business)\b/;

  const INV_KINDS = [
    { re: /\b(sip|sips|mutual ?funds?|mf)\b/, ent: /mutual|\bsip\b|\bmf\b|flexi|index fund|elss|bluechip/i, cat: "Equity", label: "Mutual fund" },
    { re: /\bppf\b/, ent: /\bppf\b/i, cat: "FD", label: "PPF" },
    { re: /\b(ssy|sukanya)\b/, ent: /\bssy\b|sukanya/i, cat: "FD", label: "SSY" },
    { re: /\b(fd|fds|fixed deposits?)\b/, ent: /\bfd\b|fixed deposit/i, cat: "FD", label: "Fixed deposit" },
    { re: /\b(rd|recurring deposits?)\b/, ent: /\brd\b|recurring/i, cat: "FD", label: "Recurring deposit" },
    { re: /\b(gold|sgb|sovereign)\b/, ent: /gold|sgb|sovereign/i, cat: "Gold", label: "Gold" },
    { re: /\bnps\b/, ent: /\bnps\b/i, cat: "Retirement", label: "NPS" },
    { re: /\b(pf|epf|vpf|provident)\b/, ent: /provident|\bpf\b|\bepf\b|\bvpf\b/i, cat: "Retirement", label: "Provident Fund" },
    { re: /\b(stocks?|shares?)\b/, ent: /stock|share/i, cat: "Equity", label: "Stocks" },
    { re: /\bulip\b/, ent: /ulip/i, cat: "Equity", label: "ULIP" }
  ];

  // [pattern, category, subcategory, friendly label] — names match Vault's category list
  const SPEND_CATS = [
    [/\b(vegetables?|veggies|sabzi|sabji)\b/, "Grocery", "Vegetables", "Vegetables"],
    [/\bmilk\b/, "Grocery", "Milk", "Milk"],
    [/\bfruits?\b/, "Grocery", "Fruits", "Fruits"],
    [/\b(grocery|groceries|ration|supermarket|bigbasket|blinkit|zepto|dmart|kirana|food)\b/, "Grocery", "Bulk Grocery", "Groceries"],
    [/\b(restaurant|dinner|lunch|breakfast|swiggy|zomato|cafe|coffee|pizza|burger|eating out|ate out|snacks?)\b/, "Dining", "Restaurant", "Eating out"],
    [/\b(petrol|diesel|fuel|cng)\b/, "Fuel", "Petrol", "Petrol"],
    [/\b(uber|ola|rapido|auto|taxi|cab|metro|bus|train|parking|toll)\b/, "Travel", "Local Transport", "Getting around"],
    [/\b(flights?|hotels?|trip|holiday|vacation|travel)\b/, "Travel", "Flights", "Travel"],
    [/\b(electricity|electric|power bill)\b/, "Utility", "Electricity", "Electricity bill"],
    [/\b(wifi|wi-fi|internet|broadband)\b/, "Utility", "Wifi", "Internet bill"],
    [/\b(recharge|mobile bill|phone bill)\b/, "Utility", "Mobile", "Phone bill"],
    [/\b(gas|igl|cylinder|lpg)\b/, "Utility", "IGL Gas", "Gas bill"],
    [/\bwater\b/, "Grocery", "Water", "Water"],
    [/\b(doctor|hospital|clinic|checkup|dentist)\b/, "Medical", "Doctor", "Doctor"],
    [/\b(medicines?|pharmacy|chemist|tablets?)\b/, "Medical", "Medicine", "Medicine"],
    [/\b(school|tuition|fees|books?|uniform)\b/, "Education", "School", "School"],
    [/\b(coaching|classes|course)\b/, "Education", "Coaching", "Classes"],
    [/\b(gym|fitness|yoga)\b/, "Education", "Fitness", "Fitness"],
    [/\brent\b/, "Rent", "House Rent", "Rent"],
    [/\bemi\b/, "Loan", "", "Loan EMI"],
    [/\b(insurance|premium|lic)\b/, "Insurance", "General", "Insurance"],
    [/\b(movies?|netflix|hotstar|entertainment|games?|concert)\b/, "Entertainment", "Movies", "Fun"],
    [/\b(clothes|clothing|shirts?|shoes|dress|myntra|apparel)\b/, "Shopping", "Apparel", "Clothes"],
    [/\b(electronics|laptop|headphones|tv|gadgets?|phone|mobile)\b/, "Shopping", "Electronics", "Electronics"],
    [/\b(shopping|amazon|flipkart|mall)\b/, "Shopping", "Retail", "Shopping"],
    [/\b(maid|cook|cleaning|driver)\b/, "Maid", "Maid + Car Cleaning", "Home help"],
    [/\b(car service|bike service|repairs?|servicing|maintenance|society)\b/, "Service", "Car Service", "Repairs and upkeep"]
  ];
  const GROUP_NAMES = { Savings: "Bank savings", Equity: "Mutual funds & stocks", FD: "FD, PPF & deposits", Gold: "Gold", Retirement: "PF & NPS (for retirement)", Business: "Business" };

  /* ---------------- finding things in your data ---------------- */
  const STOP = new Set(["account", "fund", "funds", "the", "my", "and", "of", "bank", "plan", "scheme", "policy", "deposit", "sample", "loan"]);
  const stem = (w) => (w.length > 3 ? w.replace(/s$/, "") : w);
  const nameWords = (name) => String(name || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
  // "saving" and "savings" count as the same word
  const wordIn = (w, t) => new RegExp("\\b" + stem(w) + "s?\\b").test(t);
  function nameHit(name, t) {
    const n = String(name || "").toLowerCase().trim();
    if (!n) return false;
    if (t.includes(n)) return true;
    const words = nameWords(n);
    return words.length > 0 && words.every((w) => wordIn(w, t));
  }
  // How well a name matches: the whole name > its own words ("Papa") > only "savings"
  function nameScore(name, t) {
    if (!nameHit(name, t)) return 0;
    const n = String(name || "").toLowerCase().trim(), words = nameWords(n);
    return (t.includes(n) ? 100 : 0) + words.filter((w) => stem(w) !== "saving").length * 10 + words.length;
  }
  const byScore = (list, key, t) => list.map((x) => [x, nameScore(x[key], t)]).filter((a) => a[1] > 0).sort((a, b) => b[1] - a[1]).map((a) => a[0]);
  const investments = () => appData.investments || (appData.investments = []);
  const savingsHoldings = () => investments().filter((h) => isSavingsCategory(h.category));
  function pickSavings(t) {
    const list = savingsHoldings();
    return list.length ? (byScore(list, "entity", t)[0] || list[0]) : null;
  }
  // A savings account the sentence names by its own words ("savings papa"), not just by "savings"
  function namedSavings(t) {
    return byScore(savingsHoldings(), "entity", t).find((h) => t.includes(String(h.entity).toLowerCase().trim()) ||
      nameWords(h.entity).some((w) => stem(w) !== "saving" && wordIn(w, t))) || null;
  }
  function findHoldings(t) {
    const pool = investments().filter((h) => !isSavingsCategory(h.category));
    const byName = byScore(pool, "entity", t);
    if (byName.length) return { list: byName, kind: null };
    const kind = INV_KINDS.find((k) => k.re.test(t));
    if (!kind) return { list: [], kind: null };
    let list = pool.filter((h) => kind.ent.test(h.entity || ""));
    if (!list.length) list = pool.filter((h) => String(h.category || "").toLowerCase() === kind.cat.toLowerCase());
    return { list, kind };
  }
  function normLoanType(w) {
    const s = String(w || "").toLowerCase();
    if (/home|house|housing/.test(s)) return "Home";
    if (/car|vehicle/.test(s)) return "Car";
    if (/student|education/.test(s)) return "Education";
    const m = s.match(/personal|bike|gold|business/);
    return m ? titleCase(m[0]) : titleCase(s.replace(/\s*loan\s*/, "").trim() || "Other");
  }
  const loanName = (l) => { const c = String(l.category || "").trim(); return /loan/i.test(c) ? c : (c ? c + " loan" : "Loan"); };

  /* ---------------- understanding a sentence ---------------- */
  // Voice typing often writes short names as "N.P.S." or "n p s": turn them back into "nps"
  const ACRONYMS = ["epf", "vpf", "nps", "ppf", "sip", "ssy", "sgb", "emi", "lic", "fd", "rd", "pf", "mf"];
  function normalize(raw) {
    let t = String(raw || "").toLowerCase().replace(/\s+/g, " ").trim();
    ACRONYMS.forEach((a) => { t = t.replace(new RegExp("\\b" + a.split("").join("[. ]?") + "\\b\\.?", "g"), a); });
    return t;
  }
  function moneyIn(t) {
    // Weights and gold purity ("10 g", "22K") are not money
    let tm = stripWeights(t).replace(/\b(14|18|22|24)\s*(kt|karat|carat|ct)\b/g, " ");
    if (/\b(gold|sgb|jewell?ery)\b/.test(t) && (/\b(rate|price)\b/.test(t) || tm !== t)) tm = tm.replace(/\b(14|18|22|24)\s*k\b/g, " ");
    return parseAmount(tm);
  }
  // Words that end a name: "savings chetan from salary" → "chetan"
  const NAME_END = new Set(("a an the my our is are was were be now balance total has have had became went got get from by with today yesterday " +
    "in on at to into for of using via and or bank account accounts please money amount rs rupees inr lakh lakhs lac lacs crore crores cr thousand " +
    "hundred k l which that this also more extra as it its me i we worth value left emi per month monthly every each just only again back").split(" "));
  // Up to 3 words right after one of `preps` ("spent 300 on a haircut" → "Haircut"), stopping at words like "from" or a number
  function phraseAfter(t, preps) {
    const re = new RegExp("\\b(?:" + preps + ")\\s+([^.,!?]+)", "g");
    let m;
    while ((m = re.exec(t))) {
      const words = m[1].split(" "), out = [];
      let i = 0;
      while (i < words.length && /^(a|an|the|my|our|some)$/.test(words[i])) i++;
      for (; i < words.length && out.length < 3; i++) {
        const w = words[i];
        if (NAME_END.has(w) || !/^[a-z][a-z'&-]*$/.test(w)) break;
        out.push(ACRONYMS.includes(w) ? w.toUpperCase() : titleCase(w));
      }
      if (out.length) return out.join(" ");
      re.lastIndex = m.index + 1;
    }
    return "";
  }
  // "add 10 lakh to savings chetan" → "Savings Chetan"
  function savingsNameIn(t) {
    const w = phraseAfter(t, "savings?(?:\\s+(?:account|a/c))?(?:\\s+(?:of|for))?");
    return w ? "Savings " + w : "";
  }
  const dayOffset = (t) => (/day before yesterday/.test(t) ? 2 : /\byesterday\b/.test(t) ? 1 : 0);
  const dateFromOffset = (n) => { const d = new Date(); d.setDate(d.getDate() - (Number(n) || 0)); return d; };

  // Returns a plan: a check card (every part changeable), an answer, a question, or a short message.
  function understand(raw) {
    const t = normalize(raw);
    const ctx = { t, raw: String(raw || "").trim(), amt: moneyIn(t), when: dayOffset(t) };
    const p = understandCtx(ctx);
    p.ctx = ctx;
    return p;
  }
  function understandCtx(ctx) {
    const { t, amt } = ctx;
    const when = dateFromOffset(ctx.when);
    if (QUESTION.test(t)) return answer(t, amt);

    // Gold rate: "gold rate is 12,500 per gram", "use online gold rate"
    if (GOLD() && /\bgold\b/.test(t) && /\b(rate|price)\b/.test(t)) {
      if (/\b(live|online|internet|market|today's price)\b/.test(t) && /\b(use|switch|go back)\b/.test(t)) return liveGoldPlan();
      if (amt) return goldRatePlan(t, amt);
      return answer(t, null);
    }
    // Gold by weight: "my gold jewellery is 55 grams", "bought 10 g gold for 75,000"
    const goldWords = /\b(gold|sgb|sovereign|jewell?ery|ornaments?|necklace|chains?|bangles?|rings?|earrings?)\b/;
    if (GOLD()) {
      const w = GOLD().gramsIn(t, /\b(sgb|sovereign|bonds?)\b/.test(t));
      if (w.count && w.grams > 0 && (goldWords.test(t) || goldHoldings().some((h) => nameHit(h.entity, t)))) return goldWeightPlan(t, w.grams, amt, when);
    }
    // Monthly plans: "my PF is 12,500 a month", "salary is 1 lakh per month"
    if (PLAN.test(t) && amt) {
      const yearly = YEARLY.test(t) ? amt : amt * 12;
      const invHit = INV_KINDS.some((k) => k.re.test(t));
      if (/\b(salary|income|bonus)\b/.test(t) && !invHit) return incomePlan(t, yearly);
      const hs = findHoldings(t);
      if (hs.list.length > 1) return ask("Which investment is that for?", hs.list.map((h) => ({ label: h.entity, plan: () => contributionPlan(h, yearly) })));
      if (hs.list.length === 1) return contributionPlan(hs.list[0], yearly);
    }
    if (EARN.test(t) && /\brefund\b/.test(t) && amt) return refundPlan(t, ctx.raw, amt, when);

    const type = guessType(t);
    const signal = type !== "spend" || SPEND_CATS.some(([re]) => re.test(t)) || SPEND.test(t);
    if (!amt && !signal) return info("Sorry, I didn't catch that.", "Try saying it like: “Spent 500 on vegetables”, “Add 10 lakh to NPS” or “Salary 1 lakh came”.");
    return draftPlan(draftFor(type, ctx));
  }

  // Best guess of what kind of thing happened. The check card lets you change it.
  const ADD_VERB = /\b(add|added|adding|put|putting|invest|invested|investing|deposit|deposited|transfer|transferred|top ?up|topped up|moved?|saved?|sip)\b/;
  const WITHDRAW = /\b(withdr[ae]w|withdrawn|withdraw|took out|take out|taken out)\b/;
  function guessType(t) {
    if (/\bloans?\b/.test(t) && !/\bemi\b/.test(t)) return "loan";
    if (WITHDRAW.test(t)) return "spend";
    const addVerb = ADD_VERB.test(t);
    const savingsHit = SAVINGS_WORDS.test(t) || /\bbank\b/.test(t);
    const holdHit = INV_KINDS.some((k) => k.re.test(t)) || /\binvest/.test(t) ||
      investments().some((h) => !isSavingsCategory(h.category) && nameHit(h.entity, t));
    const setVerb = SETV.test(t) && !SPEND.test(t) && !EARN.test(t) && !addVerb;
    if (EARN.test(t) && !addVerb) return "income";
    if (savingsHit || holdHit) {
      if (setVerb) return "set";
      if (addVerb || !SPEND.test(t) || (holdHit && /\b(bought|buy|purchased)\b/.test(t))) return "add";
    }
    if (PROPERTY_WORDS.test(t) && /\b(worth|value|valued|price|is now)\b/.test(t)) return "set";
    if (EARN.test(t)) return "income";
    return "spend";
  }

  /* ---------------- the check card: a draft you can change ---------------- */
  const TYPE_LIST = [
    ["spend", "Money went out"],
    ["income", "Money came in"],
    ["add", "Saved or invested"],
    ["set", "It's now worth…"],
    ["loan", "Loan: I now owe…"]
  ];
  const TYPE_LOOK = { spend: "out", income: "in", add: "invest", set: "update", loan: "owe" };
  const SPEND_OPTS = (() => {
    const seen = new Set(), out = [];
    SPEND_CATS.forEach(([, cat, sub, label]) => { if (!seen.has(label)) { seen.add(label); out.push({ label, cat, sub }); } });
    out.push({ label: "Other bills", cat: "Utility", sub: "" }, { label: "Something else", cat: "Misc", sub: "" });
    return out;
  })();
  const INCOME_SOURCES = ["Salary", "Bonus", "Rent received", "Interest", "Dividend", "Gift", "Money received", "Something else"];
  const CUSTOM_CATS = new Set(["Other bills", "Something else"]);
  const LOAN_KINDS = ["Home", "Car", "Personal", "Education", "Gold", "Business", "Other"];
  const holdingById = (id) => investments().find((h) => String(h.id) === String(id));
  const svKey = (h) => "sv:" + h.id;
  const isWeighedGold = (h) => !!(h && GOLD() && GOLD().rate24() && GOLD().parseGold(h));

  function draftFor(type, ctx, prev) {
    const t = ctx.t || "";
    const d = { type, amount: prev ? prev.amount : (ctx.amt || 0), when: prev ? prev.when : (ctx.when || 0), raw: ctx.raw || "", guessed: {} };
    const sv = pickSavings(t);
    if (type === "spend") {
      const hit = SPEND_CATS.find(([re]) => re.test(t));
      d.cat = hit ? hit[3] : "";
      if (!hit && (WITHDRAW.test(t) || phraseAfter(t, "on|for"))) { d.cat = "Something else"; d.guessed.cat = !WITHDRAW.test(t); }
      d.from = /\b(credit card|card)\b/.test(t) ? "card" : /\bcash\b/.test(t) ? "cash" : (sv && covers(sv, d.amount) ? svKey(sv) : "none");
      const at = t.match(/\b(?:at|from)\s+([a-z][a-z0-9&' -]{1,28}?)(?:\s+(?:for|on|with|by|using|today|yesterday)\b|$)/);
      d.merchant = at && !/\b(bank|savings?|account)\b/.test(at[1]) ? titleCase(at[1].trim()) : "";
    } else if (type === "income") {
      d.source = /salary/.test(t) ? "Salary" : /bonus/.test(t) ? "Bonus" : /\brent\b/.test(t) ? "Rent received"
        : /interest/.test(t) ? "Interest" : /dividend/.test(t) ? "Dividend" : /\bgift/.test(t) ? "Gift" : incomePhrase(t) ? "Something else" : "Money received";
      if (d.source === "Something else") d.guessed.source = true;
      d.into = sv ? svKey(sv) : "none";
    } else if (type === "add" || type === "set") {
      d.target = "";
      const hs = findHoldings(t), invHit = hs.list.length || hs.kind;
      // "to savings" means savings is where it goes; "from savings to PPF" means it's paid from savings
      const savingsWord = SAVINGS_WORDS.test(t) || /\bbank\b/.test(t);
      const intoSavings = /\b(to|into|in) (my |the |our )?(savings?|bank)\b/.test(t) ||
        (savingsWord && !/\bfrom (my |the |our )?(savings?|bank)\b/.test(t) && !invHit);
      const props = appData.real_estate || [];
      if (intoSavings) {
        const named = namedSavings(t), suggest = named ? "" : savingsNameIn(t);
        if (named) d.target = "inv:" + named.id;
        else if (suggest) { d.target = "new:Savings:Savings Account"; d.name = suggest; d.guessed.name = true; }
        else if (sv) { d.target = "inv:" + sv.id; if (savingsHoldings().length > 1) d.guessed.target = true; }
        else d.target = "new:Savings:Savings Account";
      } else if (invHit) {
        if (hs.list.length) { d.target = "inv:" + hs.list[0].id; if (hs.list.length > 1) d.guessed.target = true; }
        else d.target = "new:" + hs.kind.cat + ":" + hs.kind.label;
      } else if (type === "set" && PROPERTY_WORDS.test(t)) {
        const hit = byScore(props, "property", t);
        const list = hit.length ? hit : /\bnew\b/.test(t) ? [] : props;
        if (list.length) { d.target = "re:" + list[0].id; if (list.length > 1 || !hit.length) d.guessed.target = props.length > 1; }
        else d.target = "newprop";
      }
      if (type === "add") d.from = defaultFrom(d, t);
    } else if (type === "loan") {
      const tm = t.match(LOAN_TYPES);
      const kind = tm ? normLoanType(tm[1]) : null;
      const loans = appData.loans || [];
      const isKind = (l) => normLoanType(l.category) === kind || new RegExp("\\b" + String(kind).toLowerCase() + " loan\\b").test(String(l.notes || "").toLowerCase());
      const named = loans.filter((l) => nameHit(l.category, t) && !/^(home|house|car|personal|education|gold|business|other)?( loan)?$/i.test(String(l.category || "").trim()));
      const matches = named.length ? named : kind ? loans.filter(isKind) : loans;
      const isNew = /\b(took|taken|take|new|started|applied)\b/.test(t) || /\bgot (a|an)\b/.test(t);
      if (isNew || !matches.length) d.target = "newloan:" + (kind || "Other");
      else { d.target = "loan:" + matches[0].id; if (matches.length > 1) d.guessed.target = true; }
    }
    if (!d.name) d.name = defaultNameFor(d, t);
    return d;
  }
  const incomePhrase = (t) => { const w = phraseAfter(t, "from|for"); return /\b(bank|savings?|account|salary)\b/i.test(w) ? "" : w; };

  /* ---------------- naming something new ---------------- */
  // "new": a new holding, property or loan (needs a name of its own); "call": an optional name for "Something else"
  function nameKind(d) {
    const tg = d.target || "";
    if ((d.type === "add" || d.type === "set") && (tg.startsWith("new:") || tg === "newprop")) return "new";
    if (d.type === "loan" && tg.startsWith("newloan:")) return "new";
    if (d.type === "spend" && CUSTOM_CATS.has(d.cat)) return "call";
    if (d.type === "income" && d.source === "Something else") return "call";
    return "";
  }
  const lowerSet = (arr) => new Set(arr.map((x) => String(x || "").trim().toLowerCase()).filter(Boolean));
  function takenNames(d) {
    const tg = d.target || "";
    if (tg === "newprop") return lowerSet((appData.real_estate || []).map((x) => x.property));
    if (tg.startsWith("newloan:")) return lowerSet((appData.loans || []).map(loanName));
    return lowerSet(investments().map((h) => h.entity));
  }
  function uniqueName(base, taken) {
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) if (!taken.has((base + " " + i).toLowerCase())) return base + " " + i;
  }
  function defaultNameFor(d, t) {
    const tg = d.target || "", kind = nameKind(d);
    if (kind === "call") return d.type === "spend" ? (WITHDRAW.test(t || "") ? "Cash withdrawal" : phraseAfter(t || "", "on|for")) : incomePhrase(t || "");
    if (kind !== "new") return "";
    let base;
    if (tg === "newprop") { const m = (t || "").match(PROPERTY_WORDS); base = m ? titleCase(m[1]) : "Property"; }
    else if (tg.startsWith("newloan:")) { const k = tg.slice(8); base = k === "Other" ? "Loan" : k + " loan"; }
    else base = tg.split(":").slice(2).join(":");
    return uniqueName(base, takenNames(d));
  }
  // Where money added to an investment comes from: your bank savings, unless it's going into savings itself
  // Does this savings account have enough for the amount? (no amount yet counts as yes)
  const covers = (sv, amt) => !(Number(amt) > 0) || lakhToRs(sv.current_value_lakh) >= Number(amt);
  function defaultFrom(d, t) {
    if (!d.target || /^new:Savings/.test(d.target)) return "none";
    const tgt = d.target.startsWith("inv:") ? holdingById(d.target.slice(4)) : null;
    if (tgt && isSavingsCategory(tgt.category)) return "none";
    const others = savingsHoldings().filter((h) => h !== tgt);
    const named = byScore(others, "entity", t || "")[0];
    const sv = named || others.find((h) => covers(h, d.amount)) || others[0];
    return sv && covers(sv, d.amount) ? svKey(sv) : "none";
  }

  function targetOptions(d) {
    const sorted = investments().slice().sort((a, b) => (isSavingsCategory(b.category) ? 1 : 0) - (isSavingsCategory(a.category) ? 1 : 0));
    const opts = sorted.map((h) => ({ v: "inv:" + h.id, group: isSavingsCategory(h.category) ? "Bank savings" : "Investments", label: (h.entity || "Unnamed") + " · " + money(lakhToRs(h.current_value_lakh)) }));
    if (d.type === "set") (appData.real_estate || []).forEach((p) => opts.push({ v: "re:" + p.id, group: "Property", label: (p.property || "Property") + " · " + money(p.current_value) }));
    opts.push({ v: "new:Savings:Savings Account", group: "Add new", label: "New bank savings account" });
    if (d.type === "set") opts.push({ v: "newprop", group: "Add new", label: "New property (house, flat, land)" });
    if (d.target && d.target.startsWith("new:") && !/^new:Savings/.test(d.target)) opts.push({ v: d.target, group: "Add new", label: "New " + d.target.split(":").slice(2).join(":") });
    INV_KINDS.forEach((k) => { const v = "new:" + k.cat + ":" + k.label; if (!opts.some((o) => o.v === v)) opts.push({ v, group: "Add new", label: "New " + k.label }); });
    return opts;
  }
  function fromOptions(d) {
    const tgtId = d.target && d.target.startsWith("inv:") ? d.target.slice(4) : null;
    const opts = savingsHoldings().filter((h) => String(h.id) !== String(tgtId))
      .map((h) => ({ v: svKey(h), label: (h.entity || "Savings") + " (" + money(lakhToRs(h.current_value_lakh)) + ")" }));
    if (d.type === "spend") opts.push({ v: "card", label: "Credit card" }, { v: "cash", label: "Cash" }, { v: "none", label: "Somewhere else" });
    else opts.push({ v: "none", label: d.type === "add" ? "Somewhere else (salary, gift, FD…)" : "Somewhere else" });
    return opts;
  }
  function loanOptions() {
    const opts = (appData.loans || []).map((l) => ({ v: "loan:" + l.id, group: "My loans", label: loanName(l) + " · owe " + money(l.outstanding) }));
    LOAN_KINDS.forEach((k) => opts.push({ v: "newloan:" + k, group: "Add new", label: "New " + (k === "Other" ? "other loan" : k.toLowerCase() + " loan") }));
    return opts;
  }

  // Turn a draft into a check card with its summary and what saving it does
  function draftPlan(d) {
    const amt = Math.max(0, Math.round(Number(d.amount) || 0));
    const when = dateFromOffset(d.when);
    const p = confirmPlan({ draft: d, look: TYPE_LOOK[d.type], label: (TYPE_LIST.find((x) => x[0] === d.type) || [, ""])[1], big: money(amt), amount: amt, blocked: "" });
    const need = (msg) => { if (!p.blocked) p.blocked = msg; };
    if (!(amt > 0)) need("Type the amount.");
    const nk = nameKind(d), nm = String(d.name || "").trim(), via = String(d.via || "").trim();
    if (nk === "new") {
      if (!nm) need("Give it a name.");
      else if (takenNames(d).has(nm.toLowerCase())) need("You already have “" + nm + "”. Pick it in the list above, or give this one another name.");
    }
    const notEnough = (sv) => sv.entity + " has only " + money(lakhToRs(sv.current_value_lakh)) + ". Pick where the money came from, or update that balance first.";
    const savingsMove = (sv, delta) => (sv ? arrow(lakhToRs(sv.current_value_lakh), lakhToRs(sv.current_value_lakh) + delta) : "");

    if (d.type === "spend") {
      const opt = SPEND_OPTS.find((o) => o.label === d.cat);
      if (!opt) need("Pick what it was for.");
      const custom = !!(opt && CUSTOM_CATS.has(opt.label) && nm);
      const sv = d.from && d.from.startsWith("sv:") ? holdingById(d.from.slice(3)) : null;
      const card = d.from === "card" ? "Credit Card" : d.from === "cash" ? "Cash" : d.from === "none" && via ? via : "Bank";
      if (sv) p.rows.push(["Comes out of", sv.entity + " (" + savingsMove(sv, -amt) + ")"]);
      if (sv && !covers(sv, amt)) need(notEnough(sv));
      if (d.from === "none" && via) p.rows.push(["Paid with", via]);
      if (!savingsHoldings().length && d.from === "none") p.note = "Tip: tell me your bank balance (“my savings is 50,000”) and I'll keep it up to date.";
      p.title = opt ? (opt.label === "Loan EMI" ? "Paid loan EMI" : "Spent on " + (custom ? nm : opt.label.toLowerCase())) : "Spent";
      p.apply = () => {
        let sub = custom ? nm : opt.sub;
        if (opt.label === "Loan EMI") sub = /home|house/i.test(d.raw) ? "Home Loan" : /personal/i.test(d.raw) ? "Personal Loan" : "";
        (appData.transactions || (appData.transactions = [])).push({
          id: nextId(appData.transactions), date: isoDate(when), merchant: d.merchant || (custom ? nm : opt.label), amount: amt,
          category: opt.cat, subcategory: sub, card, source_statement: "Simple mode", notes: d.raw
        });
        addToTaxonomy("category", opt.cat, "");
        if (sub) addToTaxonomy("subcategory", sub, opt.cat);
        moveSavings(sv, -amt);
      };
    } else if (d.type === "income") {
      const sv = d.into && d.into.startsWith("sv:") ? holdingById(d.into.slice(3)) : null;
      const custom = d.source === "Something else";
      const source = custom ? (nm || "Money received") : (d.source || "Money received");
      if (sv) p.rows.push(["Goes into", sv.entity + " (" + savingsMove(sv, amt) + ")"]);
      else if (via) p.rows.push(["Goes into", via]);
      p.title = custom && nm ? "Money came in: " + nm : source + " came in";
      p.apply = () => {
        (appData.income_received || (appData.income_received = [])).push({
          id: nextId(appData.income_received), date: isoDate(when), source, amount: amt, account: sv ? sv.entity : via, notes: d.raw
        });
        moveSavings(sv, amt);
      };
    } else if (d.type === "add" || d.type === "set") {
      const isNew = !!(d.target && d.target.startsWith("new:")), isNewProp = d.target === "newprop";
      const h = d.target && d.target.startsWith("inv:") ? holdingById(d.target.slice(4)) : null;
      const prop = d.target && d.target.startsWith("re:") ? (appData.real_estate || []).find((x) => "re:" + x.id === d.target) : null;
      const newCat = isNew ? d.target.split(":")[1] : "";
      const name = h ? h.entity : prop ? prop.property : nm;
      const fromOutside = d.type === "add" && d.from === "none" && via;
      if (!h && !prop && !isNew && !isNewProp) need(d.type === "add" ? "Pick where the money went." : "Pick which one.");
      if (isWeighedGold(h)) {
        const g = GOLD().parseGold(h).grams;
        need(d.type === "set"
          ? h.entity + " is valued by weight (" + gtxt(g) + " × today's gold rate), so its value updates by itself. To change it, say “" + h.entity + " is 55 grams”."
          : h.entity + " is counted in grams. Say it like “bought 10 g gold for 75,000” instead.");
      }
      const before = h ? lakhToRs(h.current_value_lakh) : prop ? Number(prop.current_value || 0) : 0;
      const after = d.type === "add" ? before + amt : amt;
      if (isNew || isNewProp) { if (name) p.rows.push(["New", name + " · " + (isNewProp ? "House & land" : (GROUP_NAMES[newCat] || newCat))]); }
      else if (name) p.rows.push([d.type === "add" ? "Into" : "Which", name + " (" + arrow(before, after) + ")"]);
      if (fromOutside) p.rows.push(["Money from", via]);
      const sv = d.type === "add" && d.from && d.from.startsWith("sv:") ? holdingById(d.from.slice(3)) : null;
      if (sv) {
        p.rows.push(["Comes out of", sv.entity + " (" + savingsMove(sv, -amt) + ")"]);
        if (!covers(sv, amt)) need(notEnough(sv));
        if (h && !isSavingsCategory(h.category)) p.note = "You still own this money, so “I have” stays the same.";
      }
      if (d.type === "set" && !isNew && !isNewProp && before !== after && name) p.note = (after > before ? "Up by " : "Down by ") + money(Math.abs(after - before)) + ".";
      p.title = d.type === "add" ? "Added " + money(amt) + " to " + (name || "savings") + (fromOutside ? " from " + via : "") : (name || "Balance") + " is now " + money(amt);
      p.apply = () => {
        if (h) {
          h.current_value_lakh = rsToLakh(after);
          if (d.type === "add" && !isSavingsCategory(h.category)) h.invested_lakh = rsToLakh(lakhToRs(h.invested_lakh) + amt);
        } else if (prop) {
          prop.current_value = after;
        } else if (isNew) {
          const savings = /^Savings$/i.test(newCat);
          investments().push({ id: nextId(investments()), entity: nm, term: savings ? "Short Term" : "Long Term", category: newCat,
            expiry: "", invested_lakh: savings ? "" : rsToLakh(amt), current_value_lakh: rsToLakh(amt), annual_contribution_lakh: "",
            realized_profit_lakh: 0, owner: "", client_id: "", policy_number: "", due_date: "", notes: "Added in Simple mode" + (fromOutside ? " · from " + via : "") });
        } else if (isNewProp) {
          const props = appData.real_estate || (appData.real_estate = []);
          props.push({ id: nextId(props), property: nm, address: "", owner: "", purchase_year: "", acquired_cost: "", current_value: amt,
            outstanding_loan: 0, monthly_rent: 0, annual_contribution: "", notes: "Added in Simple mode" });
        }
        moveSavings(sv, -amt);
      };
    } else if (d.type === "loan") {
      const loans = appData.loans || (appData.loans = []);
      const l = d.target && d.target.startsWith("loan:") ? loans.find((x) => "loan:" + x.id === d.target) : null;
      const kind = d.target && d.target.startsWith("newloan:") ? d.target.slice(8) : null;
      if (!l && !kind) need("Pick which loan.");
      if (l) {
        const b = Number(l.outstanding || 0);
        p.rows.push(["Loan", loanName(l) + " (" + arrow(b, amt) + ")"]);
        if (b > amt) p.note = "Nice! You paid off " + money(b - amt) + ".";
        p.title = loanName(l) + " left is " + money(amt);
      } else if (kind) {
        if (nm) p.rows.push(["New loan", nm]);
        p.title = "Added " + (nm || "loan") + " of " + money(amt);
      }
      p.apply = () => {
        if (l) l.outstanding = amt;
        else loans.push({ id: nextId(loans), category: nm, outstanding: amt, end_year: "", emi: "",
          notes: "Added in Simple mode" + (kind !== "Other" && normLoanType(nm) !== kind ? " · " + kind + " loan" : "") });
      };
    }
    return p;
  }

  /* ---------------- plans ---------------- */
  const ask = (question, options, grid) => ({ kind: "ask", question, options, grid: !!grid });
  const info = (title, text) => ({ kind: "info", title, text });
  const confirmPlan = (o) => Object.assign({ kind: "confirm", rows: [], note: "" }, o);
  // Before → after. When rounding to lakh would hide the change (₹1.5 lakh → ₹1.5 lakh), show exact rupees.
  const exact = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  const pair = (a, b) => (money(a) === money(b) ? [exact(a), exact(b)] : [money(a), money(b)]);
  const arrow = (a, b) => pair(a, b).join(" → ");

  function fromSavings(t, amt, sign) {
    if (/\b(credit card|card)\b/.test(t)) return { label: "Credit card", card: "Credit Card", sv: null };
    if (/\bcash\b/.test(t)) return { label: "Cash", card: "Cash", sv: null };
    const sv = pickSavings(t);
    if (!sv) return { label: "", card: "Bank", sv: null };
    const b = lakhToRs(sv.current_value_lakh);
    return { label: sv.entity + " (" + arrow(b, b + sign * amt) + ")", card: "Bank", sv };
  }
  const moveSavings = (sv, delta) => { if (sv) sv.current_value_lakh = rsToLakh(lakhToRs(sv.current_value_lakh) + delta); };

  function refundPlan(t, raw, amt, when) {
    const src = fromSavings(t, amt, +1);
    const rows = [["What", "Refund"], ["When", whenLabel(when)]];
    if (src.label) rows.push(["Goes to", src.label]);
    return confirmPlan({
      look: "in", label: "Money came back", big: money(amt), rows, title: "Refund came back", amount: amt,
      note: "Counted as money back on your spending, not as income.",
      apply: () => {
        appData.transactions.push({ id: nextId(appData.transactions), date: isoDate(when), merchant: "Refund", amount: -amt,
          category: "Reversal", subcategory: "", card: src.card, source_statement: "Simple mode", notes: raw });
        moveSavings(src.sv, amt);
      }
    });
  }

  function contributionPlan(h, yearly) {
    const before = lakhToRs(h.annual_contribution_lakh);
    const rows = [["Investment", h.entity], ["You add", money(yearly / 12) + " a month"], ["That's", money(yearly) + " a year"]];
    if (before) rows.push(["Before", money(before) + " a year"]);
    return confirmPlan({
      look: "invest", label: "Regular saving plan", big: money(yearly / 12) + " a month", rows,
      note: "This is used for your future plan. It doesn't change today's balance.",
      title: h.entity + ": " + money(yearly / 12) + " a month", amount: yearly / 12,
      apply: () => { h.annual_contribution_lakh = rsToLakh(yearly); }
    });
  }
  function incomePlan(t, yearly) {
    const name = /bonus/.test(t) ? "Bonus" : "Salary";
    const segs = appData.projection_segments || (appData.projection_segments = []);
    const seg = segs.find((s) => s.type === "income" && new RegExp(name, "i").test(s.name || ""));
    const before = seg ? effectiveAnnual(seg) / 12 : 0;
    const rows = [["What", name], ["Now", money(yearly / 12) + " a month"]];
    if (seg) rows.splice(1, 0, ["Before", money(before) + " a month"]);
    return confirmPlan({
      look: "in", label: "Monthly " + name.toLowerCase(), big: money(yearly / 12) + " a month", rows,
      note: "This updates your plan for the future. To log money that came in today, say “" + name.toLowerCase() + " came in”.",
      title: name + " is " + money(yearly / 12) + " a month", amount: yearly / 12,
      apply: () => {
        if (seg) { seg.monthly_amount = Math.round(yearly / 12); seg.annual_amount = Math.round(yearly); return; }
        segs.push({ id: nextId(segs), name, type: "income", monthly_amount: Math.round(yearly / 12), annual_amount: Math.round(yearly),
          yoy_growth_pct: 8, return_pct: 0, start_year: new Date().getFullYear(), end_year: 2046, current_balance: 0, notes: "Added in Simple mode" });
      }
    });
  }

  /* ---------------- gold ---------------- */
  const goldHoldings = () => (GOLD() ? investments().filter((h) => GOLD().isGoldHolding(h)) : []);
  const isBondText = (x) => /\b(sgb|sovereign|bonds?)\b/i.test(String(x || ""));
  function goldWorth(rate24) {
    return goldHoldings().reduce((sum, h) => {
      const p = GOLD().parseGold(h);
      return sum + (p ? p.grams * rate24 * p.karat / 24 : lakhToRs(h.current_value_lakh));
    }, 0);
  }
  function goldRatePlan(t, amt) {
    let rate = amt, per10 = /\b10\s*(g|gm|gms|grams?)\b/.test(t);
    if (per10) rate = amt / 10;
    const k = t.match(/\b(22|18|14)\s*(k|kt|karat|carat|ct)\b/);
    const karat = k ? Number(k[1]) : 24;
    let r24 = Math.round(rate * 24 / karat);
    let guessed = false;
    if (!per10 && r24 > 60000) { r24 = Math.round(r24 / 10); guessed = true; }
    if (!(r24 >= 1000 && r24 <= 200000)) return info("That rate doesn't look right.", "Say the price for 1 gram of 24K gold, like “gold rate is 12,500 per gram”.");
    const before = GOLD().rate24();
    const s = GOLD().summary();
    const rows = [["Gold rate (24K)", exact(r24) + " a gram"], ["22K", exact(r24 * 22 / 24) + " a gram"]];
    if (before) rows.push(["Before", exact(before) + " a gram (24K)"]);
    if (s.grams) rows.push(["Your gold", gtxt(s.grams) + " → worth " + money(goldWorth(r24))]);
    return confirmPlan({
      look: "update", label: "Use your gold rate", big: exact(r24) + " a gram", rows,
      note: (guessed ? "That looked like the price for 10 grams, so I divided it by 10. " : "") + "I'll use this instead of the online price until you say “use online gold rate”.",
      title: "Gold rate set to " + exact(r24) + " a gram", amount: r24,
      apply: () => { GOLD().setManual(r24); }
    });
  }
  function liveGoldPlan() {
    return confirmPlan({
      look: "update", label: "Use the online gold price", big: "Online price",
      rows: [["Now", GOLD().summary().manual ? "your rate " + exact(GOLD().rate24()) + " a gram" : "already the online price"], ["Next", "today's price + import duty"]],
      title: "Using the online gold price", amount: 0,
      apply: () => { GOLD().useLive(); setTimeout(() => { GOLD().refresh(false).finally(() => GOLD().afterRateChange()); }, 0); }
    });
  }
  function goldWeightPlan(t, grams, amt, when) {
    const adding = /\b(bought|buy|added|add|got|purchased|gifted|received)\b/.test(t);
    const all = goldHoldings();
    let list = all.filter((h) => nameHit(h.entity, t));
    if (!list.length && isBondText(t)) list = all.filter((h) => isBondText(h.entity));
    else if (!list.length && /\b(jewell?ery|ornaments?|necklace|chains?|bangles?|rings?|earrings?)\b/.test(t)) list = all.filter((h) => !isBondText(h.entity));
    if (!list.length) list = all;
    const kindLabel = isBondText(t) ? "Sovereign Gold Bond" : /\bcoins?\b/.test(t) ? "Gold coin" : "Gold Jewellery";
    const fresh = () => newGoldHolding(kindLabel, t, grams, amt);
    const go = (h) => (adding ? addGoldGrams(h, t, grams, amt, when) : setGoldGrams(h, grams));
    if (!list.length) return fresh();
    if (list.length > 1) return ask(adding ? "Which gold did you add to?" : "Which gold is " + gtxt(grams) + "?",
      list.map((h) => ({ label: h.entity, plan: () => go(h) })).concat(adding ? [{ label: "A new " + kindLabel, plan: fresh }] : []));
    return go(list[0]);
  }
  // Put a new total weight into the note: replace its one weight, or add one
  function notesWithGrams(h, grams) {
    const unit = isBondText(h.entity) ? " units" : " g";
    const notes = String(h.notes || "");
    const inNotes = GOLD().gramsIn(notes, true).count;
    const inName = GOLD().gramsIn(h.entity, true).count;
    if (inName || inNotes > 1) return null;
    const total = (+Number(grams).toFixed(3)) + unit;
    if (inNotes === 1) return notes.replace(new RegExp(WEIGHTS.source), total);
    return (notes.trim() ? notes.trim() + " · " : "") + total;
  }
  function setGoldGrams(h, grams) {
    const p = GOLD().parseGold(h);
    const notes = notesWithGrams(h, grams);
    if (notes === null) return info("Please change this one in the Investments tab.", h.entity + " lists its grams in more than one place, so I can't safely change the note.");
    const karat = p ? p.karat : (isBondText(h.entity) ? 24 : 22);
    const r = GOLD().rateFor(karat);
    const rows = [["Holding", h.entity], ["Before", p ? gtxt(p.grams) : "No grams yet"], ["Now", gtxt(grams)]];
    rows.push(["Worth", r ? money(grams * r) + " at " + exact(r) + "/g (" + karat + "K)" : "Updates when there's a gold rate"]);
    return confirmPlan({
      look: "update", label: "Update " + h.entity, big: gtxt(grams), rows,
      note: "Its value will follow today's gold rate from now on.",
      title: h.entity + " is " + gtxt(grams), amount: r ? grams * r : 0,
      apply: () => { h.notes = notes; }
    });
  }
  function addGoldGrams(h, t, grams, amt, when) {
    const p = GOLD().parseGold(h);
    if (!p && lakhToRs(h.current_value_lakh) > 0) return info("First tell me how much " + h.entity + " weighs in total.", "Say it like “" + h.entity + " is 50 grams”, then add the new gold.");
    const total = (p ? p.grams : 0) + grams;
    const notes = notesWithGrams(h, total);
    if (notes === null) return info("Please add this in the Investments tab.", h.entity + " lists its grams in more than one place, so I can't safely change the note.");
    const karat = p ? p.karat : (isBondText(h.entity) ? 24 : 22);
    const r = GOLD().rateFor(karat);
    const src = amt ? fromSavings(t, amt, -1) : { label: "", sv: null };
    const rows = [["Into", h.entity], ["Grams", (p ? gtxt(p.grams) : "0 g") + " → " + gtxt(total)]];
    if (r) rows.push(["Worth", money(total * r)]);
    if (amt) rows.push(["You paid", money(amt)]);
    if (src.label) rows.push(["Paid from", src.label]);
    rows.push(["When", whenLabel(when)]);
    return confirmPlan({
      look: "invest", label: "Gold added", big: "+ " + gtxt(grams), rows,
      title: "Added " + gtxt(grams) + " to " + h.entity, amount: amt || (r ? grams * r : 0),
      apply: () => {
        h.notes = notes;
        if (amt) { h.invested_lakh = rsToLakh(lakhToRs(h.invested_lakh) + amt); moveSavings(src.sv, -amt); }
      }
    });
  }
  function newGoldHolding(label, t, grams, amt) {
    const bond = /Bond/.test(label);
    const karat = bond || /coin/i.test(label) ? 24 : 22;
    const r = GOLD().rateFor(karat);
    const src = amt ? fromSavings(t, amt, -1) : { label: "", sv: null };
    const value = r ? grams * r : (amt || 0);
    const rows = [["New gold", label], ["Weight", gtxt(grams) + " · " + karat + "K"], ["Worth", value ? money(value) : "Updates when there's a gold rate"]];
    if (src.label) rows.push(["Paid from", src.label]);
    return confirmPlan({
      look: "invest", label: "New gold", big: gtxt(grams), rows, title: "Added " + gtxt(grams) + " " + label.toLowerCase(), amount: value,
      apply: () => {
        investments().push({ id: nextId(investments()), entity: label, term: "Long Term", category: "Gold", expiry: "",
          invested_lakh: amt ? rsToLakh(amt) : "", current_value_lakh: rsToLakh(value), annual_contribution_lakh: "", realized_profit_lakh: 0,
          owner: "", client_id: "", policy_number: "", due_date: "", notes: (+grams.toFixed(3)) + (bond ? " units" : " g") + (bond ? "" : " " + karat + "K") });
        moveSavings(src.sv, -(amt || 0));
      }
    });
  }

  /* ---------------- answering questions ---------------- */
  function monthTx(month) { return (appData.transactions || []).filter((x) => ym(x.date) === month); }
  const spentOf = (list) => list.reduce((s, x) => s + Math.max(0, Number(x.amount) || 0), 0);
  function answer(t, amt) {
    const tx = monthTx(thisMonth());
    const savings = savingsHoldings().reduce((s, h) => s + lakhToRs(h.current_value_lakh), 0);
    if (amt && /\b(can i|could i|afford)\b/.test(t)) {
      if (!savingsHoldings().length) return info("I don't know your bank balance yet.", "Tell me first: “My savings is 1.5 lakh”.");
      return { kind: "answer", text: amt <= savings ? "Yes. Your bank savings are " + money(savings) + "." : "Not from savings alone. Your bank savings are " + money(savings) + ".",
        sub: amt <= savings ? "After spending " + money(amt) + " you'd have " + money(savings - amt) + " left." : "You'd be short by " + money(amt - savings) + ".", bars: [] };
    }
    if (GOLD() && /\bgold\b/.test(t)) {
      const s = GOLD().summary();
      if (/\b(rate|price)\b/.test(t) || !s.rows.length) {
        if (!s.rate24) return info("I don't have today's gold price yet.", "I'll get it when you're online. Or tell me your jeweller's rate: “gold rate is 12,500 per gram”.");
        return { kind: "answer", text: "Gold is " + exact(s.rate24) + " a gram for 24K and " + exact(s.rate22) + " for 22K.",
          sub: s.manual ? "This is the rate you gave me." : "International price for " + (s.priceDate || "today") + " plus " + s.duty + "% India import duty.", bars: [] };
      }
      return { kind: "answer", text: (s.grams ? "You have " + gtxt(s.grams) + " of gold, worth " : "Your gold is worth ") + money(s.value) + ".",
        sub: s.rate24 && s.grams ? "At " + exact(s.rate24) + " a gram for 24K and " + exact(s.rate22) + " for 22K." : "",
        bars: s.rows.map((r) => ({ label: r.h.entity + (r.grams ? " · " + gtxt(r.grams) : ""), value: r.value })) };
    }
    if (/\b(owe|loans?|debt)\b/.test(t)) {
      const loans = (appData.loans || []).filter((l) => Number(l.outstanding) > 0);
      const total = loans.reduce((s, l) => s + Number(l.outstanding || 0), 0);
      return { kind: "answer", text: total ? "You owe " + money(total) + " in loans." : "You don't have any loans. Great!", sub: "",
        bars: loans.map((l) => ({ label: loanName(l), value: Number(l.outstanding) })) };
    }
    if (/\b(came in|come in|earned|income|salary|received|got)\b/.test(t)) {
      const got = (appData.income_received || []).filter((r) => ym(r.date) === thisMonth());
      const total = got.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      return { kind: "answer", text: total ? money(total) + " came in this month." : "Nothing logged as coming in this month yet.",
        sub: total ? "" : "Say “salary 1 lakh came” when it arrives.", bars: got.map((r) => ({ label: r.source || "Money in", value: Number(r.amount) })) };
    }
    const cat = SPEND_CATS.find(([re]) => re.test(t));
    if (cat && /\b(spen[dt]|spending|on)\b/.test(t)) {
      const mine = tx.filter((x) => String(x.category || "").toLowerCase() === cat[1].toLowerCase());
      const prev = spentOf(monthTx(lastMonth()).filter((x) => String(x.category || "").toLowerCase() === cat[1].toLowerCase()));
      const now = spentOf(mine);
      const name = cat[1] === "Grocery" ? "groceries" : cat[3].toLowerCase();
      return { kind: "answer", text: "You spent " + money(now) + " on " + name + " this month.",
        sub: prev ? (now <= prev ? money(prev - now) + " less than last month." : money(now - prev) + " more than last month.") : "", bars: [] };
    }
    if (/\b(spen[dt]|spending|went out|expenses?)\b/.test(t)) {
      const by = {};
      tx.forEach((x) => { const v = Math.max(0, Number(x.amount) || 0); if (v) by[x.category || "Other"] = (by[x.category || "Other"] || 0) + v; });
      const bars = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, value]) => ({ label, value }));
      return { kind: "answer", text: "You spent " + money(spentOf(tx)) + " this month.", sub: bars.length ? "Biggest first:" : "", bars };
    }
    if (SAVINGS_WORDS.test(t)) {
      return savingsHoldings().length ? { kind: "answer", text: "Your bank savings are " + money(savings) + ".", sub: "", bars: [] }
        : info("I don't know your bank balance yet.", "Tell me: “My savings is 1.5 lakh”.");
    }
    const hs = findHoldings(t);
    if (hs.list.length) {
      const total = hs.list.reduce((s, h) => s + lakhToRs(h.current_value_lakh), 0);
      return { kind: "answer", text: (hs.list.length === 1 ? hs.list[0].entity + " is worth " : "Together they're worth ") + money(total) + ".", sub: "",
        bars: hs.list.length > 1 ? hs.list.map((h) => ({ label: h.entity, value: lakhToRs(h.current_value_lakh) })) : [] };
    }
    const have = totalAssets(), owe = totalLiabilities();
    return { kind: "answer", text: "Your money after loans is " + money(have - owe) + ".", sub: "You have " + money(have) + " and owe " + money(owe) + ".", bars: [] };
  }

  /* ---------------- saving + undo ---------------- */
  function snapshot() {
    const o = {};
    UNDO_KEYS.forEach((k) => { o[k] = JSON.stringify(appData[k] || []); });
    return o;
  }
  function restore(snap) {
    UNDO_KEYS.forEach((k) => { appData[k] = JSON.parse(snap[k]); });
  }
  function commit(plan) {
    const snap = snapshot();
    try {
      plan.apply();
      const log = appData.activity_log || (appData.activity_log = []);
      log.unshift({ ts: Date.now(), kind: plan.look, title: plan.title, amount: plan.amount });
      if (log.length > 50) log.length = 50;
      try { syncInvestmentBalancesFromHoldings(false); } catch (e) { console.warn(e); }
      saveAll();
    } catch (e) {
      restore(snap);
      console.error(e);
      showPlan(info("Sorry, that didn't save.", String(e.message || e)));
      return;
    }
    S.undo = snap;
    S.plan = null;
    renderSheet();
    renderMain();
    showToast("Saved: " + plan.title, true);
  }
  function undo() {
    if (!S.undo) return;
    restore(S.undo);
    S.undo = null;
    try { syncInvestmentBalancesFromHoldings(false); } catch (e) { console.warn(e); }
    saveAll();
    renderMain();
    showToast("Undone", false);
  }

  /* ---------------- voice ---------------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const VOICE_ERRORS = {
    "not-allowed": "The microphone is blocked. Allow it for this page in your browser, or type instead.",
    "service-not-allowed": "This browser doesn't allow voice here. You can type instead.",
    "no-speech": "I didn't hear anything. Tap the mic and try again.",
    "audio-capture": "I couldn't find a microphone.",
    "network": "Voice needs an internet connection in this browser. You can type instead."
  };
  function startVoice() {
    if (!SR) { showPlan(info("Voice isn't available in this browser.", "Try Chrome, Edge or Safari, or type instead.")); return; }
    if (S.listening) return;
    const rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    S.rec = rec; S.transcript = ""; S.voiceError = ""; S.cancelled = false; S.listening = true;
    rec.onresult = (e) => {
      let txt = "";
      for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
      S.transcript = txt;
      renderListening();
    };
    rec.onerror = (e) => { S.voiceError = e.error || "error"; };
    rec.onend = () => {
      S.listening = false; S.rec = null;
      renderListening();
      if (S.cancelled) return;
      if (S.transcript.trim()) handle(S.transcript);
      else if (S.voiceError) showPlan(info("Voice didn't work.", VOICE_ERRORS[S.voiceError] || "Something went wrong (" + S.voiceError + "). You can type instead."));
    };
    renderListening();
    try { rec.start(); } catch (e) { S.listening = false; renderListening(); showPlan(info("Voice didn't start.", String(e.message || e))); }
  }
  function stopVoice(cancel) {
    S.cancelled = !!cancel;
    if (S.rec) { try { cancel ? S.rec.abort() : S.rec.stop(); } catch (e) { /* already stopped */ } }
    else { S.listening = false; renderListening(); }
  }

  /* ---------------- rendering ---------------- */
  const LOOK = {
    in: { sign: "+", cls: "in", pre: "+ " }, out: { sign: "−", cls: "out", pre: "− " },
    invest: { sign: "↗", cls: "invest", pre: "" }, update: { sign: "=", cls: "update", pre: "" },
    owe: { sign: "−", cls: "out", pre: "" }
  };
  const MIC_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>';
  const CHIPS = ["Spent 500 on vegetables", "Salary 1 lakh came", "Put 5k in SIP", "My savings is 1.5 lakh", "Home loan left is 18 lakh", "How much gold do I have?", "How much did I spend this month?"];

  function buildShell() {
    root.innerHTML = `
      <div class="s-app">
        <header class="s-top">
          <h1 class="s-hello" id="s-hello">Hi! Here's your money</h1>
          <div class="s-top-actions">
            <button type="button" class="s-link" data-act="list" id="s-see-all">See all</button>
            <button type="button" class="s-link s-link-muted" data-act="detailed">Detailed view</button>
          </div>
        </header>
        <main class="s-main" id="s-main"></main>
        <section class="s-talk" aria-label="Tell me what happened">
          <h2 class="s-talk-title">Tell me what happened</h2>
          <div class="s-try">Tap one to try, or say your own</div>
          <div class="s-chips">${CHIPS.map((c) => `<button type="button" class="s-chip" data-act="chip" data-text="${esc(c)}">${esc(c)}</button>`).join("")}</div>
          <form class="s-inputrow" id="s-form" autocomplete="off">
            <div class="s-inputbox">
              <label class="s-hidden" for="s-input">Tell me what happened</label>
              <input id="s-input" type="text" enterkeyhint="send" placeholder="Type what happened…">
              <button type="submit" class="s-send" aria-label="Send"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></button>
            </div>
            <button type="button" class="s-mic" data-act="mic" aria-label="Speak">${MIC_SVG}</button>
          </form>
        </section>
        <div class="s-toast" id="s-toast" role="status" aria-live="polite" hidden></div>
        <div class="s-listen" id="s-listen" hidden></div>
        <div class="s-sheet-wrap" id="s-sheet" hidden></div>
      </div>`;
    root.querySelector("#s-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = root.querySelector("#s-input");
      const v = inp.value;
      inp.value = "";
      handle(v);
    });
  }

  function renderMain() {
    const main = root.querySelector("#s-main");
    const seeAll = root.querySelector("#s-see-all");
    root.querySelector("#s-hello").textContent = S.view === "list" ? "All my money" : "Hi! Here's your money";
    seeAll.textContent = S.view === "list" ? "Back" : "See all";
    if (isAppDataEmpty()) { main.innerHTML = emptyHtml(); return; }
    main.innerHTML = S.view === "list" ? listHtml() : homeHtml();
  }
  function emptyHtml() {
    return `
      <div class="s-card s-welcome">
        <h2>Let's start!</h2>
        <p>Tell me what you have, the way you'd say it to a friend:</p>
        <ul><li>“My savings is 50,000”</li><li>“I have 2 lakh in PPF”</li><li>“Home loan left is 18 lakh”</li></ul>
        <button type="button" class="s-btn s-btn-ghost" data-act="sample">Or look around with sample numbers</button>
      </div>`;
  }
  function homeHtml() {
    const have = totalAssets(), owe = totalLiabilities();
    const m = thisMonth();
    const cameIn = (appData.income_received || []).filter((r) => ym(r.date) === m).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const wentOut = spentOf(monthTx(m));
    const pct = cameIn ? Math.min(100, Math.round(wentOut / cameIn * 100)) : (wentOut ? 100 : 0);
    const kept = cameIn - wentOut;
    const monthNote = !cameIn && !wentOut ? "Tell me when money comes in or goes out."
      : !cameIn ? "Tell me when your salary comes in to see what you kept."
      : kept >= 0 ? "You kept " + money(kept) + " so far." : "You spent " + money(-kept) + " more than came in.";
    let recent = (appData.activity_log || []).slice(0, 4).map((a) => ({ kind: a.kind, title: a.title, amount: a.amount, when: whenLabel(new Date(a.ts)) }));
    if (!recent.length) {
      recent = (appData.transactions || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 3)
        .map((x) => ({ kind: Number(x.amount) < 0 ? "in" : "out", title: (Number(x.amount) < 0 ? "Money back from " : "Spent at ") + titleCase(String(x.merchant || x.category || "").toLowerCase()), amount: Math.abs(Number(x.amount) || 0), when: whenLabel(new Date(x.date)) }));
    }
    return `
      <div class="s-net">
        <div class="s-net-label">Your money after loans</div>
        <div class="s-net-value">${esc(money(have - owe))}${have - owe < 0 ? '<span class="s-net-neg"> (owing)</span>' : ""}</div>
        <div class="s-pills">
          <button type="button" class="s-pill s-pill-have" data-act="list"><span>I have</span><strong>${esc(money(have))}</strong></button>
          <button type="button" class="s-pill s-pill-owe" data-act="list"><span>I owe</span><strong>${esc(money(owe))}</strong></button>
        </div>
      </div>
      <div class="s-card s-month">
        <h2>This month</h2>
        <div class="s-row"><span>Came in</span><strong class="c-in">+ ${esc(money(cameIn))}</strong></div>
        <div class="s-row"><span>Went out</span><strong class="c-out">− ${esc(money(wentOut))}</strong></div>
        <div class="s-bar" aria-hidden="true"><div style="width:${pct}%"></div></div>
        <div class="s-muted">${esc(monthNote)}</div>
      </div>
      <div class="s-recent">
        <h2>What happened lately</h2>
        ${recent.length ? recent.map((r) => {
          const lk = LOOK[r.kind] || LOOK.update;
          return `<div class="s-item"><div class="s-badge ${lk.cls}" aria-hidden="true">${lk.sign}</div>
            <div class="s-item-text"><div class="s-item-title">${esc(r.title)}</div><div class="s-muted">${esc(r.when)}</div></div>
            <div class="s-item-amt c-${lk.cls}">${esc(lk.pre + money(r.amount))}</div></div>`;
        }).join("") : '<div class="s-muted">Nothing yet. Try one of the examples below.</div>'}
      </div>`;
  }
  function listHtml() {
    const groups = {};
    investments().forEach((h) => {
      const key = isSavingsCategory(h.category) ? "Savings" : (h.category || "Other");
      const gp = GOLD() && GOLD().parseGold(h);
      (groups[key] = groups[key] || []).push({ name: h.entity || "Unnamed", value: lakhToRs(h.current_value_lakh), grams: gp ? gp.grams : 0,
        say: gp ? (h.entity || "") + " is  grams" : (h.entity || "") + " is now " });
    });
    (appData.real_estate || []).forEach((p) => {
      (groups["Real Estate"] = groups["Real Estate"] || []).push({ name: p.property || "Property", value: Number(p.current_value || 0), say: (p.property || "") + " is worth " });
    });
    const order = ["Savings", "Equity", "FD", "Gold", "Retirement", "Business", "Real Estate"];
    const keys = Object.keys(groups).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
    const have = totalAssets(), owe = totalLiabilities();
    const loans = (appData.loans || []).filter((l) => Number(l.outstanding) > 0 || l.category);
    const incomes = (appData.projection_segments || []).filter((s) => s.type === "income" && effectiveAnnual(s) > 0);
    const plannedOut = (appData.projection_segments || []).filter((s) => s.type === "expense").reduce((s, x) => s + effectiveAnnual(x), 0) / 12;
    const row = (name, value, say, cls) => `<button type="button" class="s-line" data-act="say" data-text="${esc(say)}"><span>${esc(name)}</span><strong class="${cls || ""}">${esc(value)}</strong></button>`;
    return `
      <p class="s-muted s-list-hint">Tap anything to change it, or just tell me.</p>
      <div class="s-group"><div class="s-group-head c-have"><span>I have</span><span>${esc(money(have))}</span></div>
        ${keys.map((k) => {
          const items = groups[k], total = items.reduce((s, i) => s + i.value, 0);
          const g = items.reduce((s, i) => s + (i.grams || 0), 0);
          const label = (k === "Real Estate" ? "House & land" : (GROUP_NAMES[k] || k)) + (g ? " · " + gtxt(g) : "");
          const nm = (i) => i.name + (i.grams ? " · " + gtxt(i.grams) : "");
          if (items.length === 1) return row(items[0].name === label ? label : (g ? label.replace(" · " + gtxt(g), "") : label) + " · " + nm(items[0]), money(total), items[0].say);
          return `<details class="s-details"><summary><span>${esc(label)} <span class="s-count">${items.length}</span></span><strong>${esc(money(total))}</strong></summary>
            ${items.map((i) => row(nm(i), money(i.value), i.say)).join("")}</details>`;
        }).join("")}
      </div>
      ${goldRateNote()}
      <div class="s-group"><div class="s-group-head c-owe"><span>I owe</span><span>${esc(money(owe))}</span></div>
        ${loans.length ? loans.map((l) => row(loanName(l), money(l.outstanding), loanName(l) + " left is ")).join("") : '<div class="s-muted">No loans.</div>'}
      </div>
      <div class="s-group"><div class="s-group-head"><span>Every month (plan)</span></div>
        ${incomes.map((s) => row((s.name || "Income") + " comes in", "+ " + money(effectiveAnnual(s) / 12), (s.name || "Salary") + " is  per month", "c-in")).join("")}
        ${plannedOut ? row("Planned spending goes out", "− " + money(plannedOut), "", "c-out") : ""}
        ${!incomes.length && !plannedOut ? '<div class="s-muted">Say “salary is 1 lakh per month” to add it.</div>' : ""}
      </div>
      ${window.VaultCloud ? window.VaultCloud.accountHtml() : ""}`;
  }

  function goldRateNote() {
    if (!GOLD() || !goldHoldings().length) return "";
    const s = GOLD().summary();
    if (!s.rate24) return '<p class="s-muted s-gold-note">No gold price yet. Gold values are as typed until I can get today\'s rate.</p>';
    return `<p class="s-muted s-gold-note">Gold rate ${esc(exact(s.rate24))}/g (24K) · ${esc(exact(s.rate22))}/g (22K)${s.manual ? " · your rate" : " · today's price + " + esc(String(s.duty)) + "% duty"}</p>`;
  }
  function showPlan(plan) { S.plan = plan; renderSheet(); }
  // One dropdown. opts: [{ v, label }]; a placeholder shows until something is picked.
  function selectHtml(name, opts, value, placeholder) {
    const has = opts.some((o) => o.v === value);
    return `<select data-field="${name}" id="s-f-${name}">` +
      (placeholder ? `<option value=""${has ? "" : " selected"} disabled>${esc(placeholder)}</option>` : "") +
      opts.map((o, i) => {
        const prev = i ? opts[i - 1].group : undefined;
        const head = o.group !== prev ? (prev ? "</optgroup>" : "") + (o.group ? `<optgroup label="${esc(o.group)}">` : "") : "";
        return head + `<option value="${esc(o.v)}"${o.v === value ? " selected" : ""}>${esc(o.label)}</option>`;
      }).join("") + (opts.length && opts[opts.length - 1].group ? "</optgroup>" : "") + "</select>";
  }
  function fieldHtml(label, name, control, guessed) {
    return `<div class="s-f${guessed ? " s-guess" : ""}"><label for="s-f-${name}">${esc(label)}${guessed ? ' <em>I guessed, please check</em>' : ""}</label>${control}</div>`;
  }
  // The check card: what Vault understood, with every part changeable
  const textHtml = (name, value, placeholder) =>
    `<input data-field="${name}" id="s-f-${name}" type="text" autocomplete="off" maxlength="60" value="${esc(value || "")}" placeholder="${esc(placeholder || "")}">`;
  function namePlaceholder(d) {
    const tg = d.target || "";
    if (tg === "newprop") return "e.g. Flat in Pune";
    if (tg.startsWith("newloan:")) return "e.g. Car loan (Honda)";
    if (/^new:Savings/.test(tg)) return "e.g. Savings Papa, HDFC savings";
    return "e.g. " + (tg.split(":").slice(2).join(":") || "NPS") + " Maa";
  }
  function draftFormHtml(p) {
    const d = p.draft;
    const g = d.guessed || {};
    const f = [];
    const nameBox = () => {
      const kind = nameKind(d);
      if (kind === "new") f.push(fieldHtml("Name", "name", textHtml("name", d.name, namePlaceholder(d)), g.name));
      else if (kind === "call") f.push(fieldHtml("Call it (optional)", "name", textHtml("name", d.name, d.type === "spend" ? "e.g. Haircut, Kids party" : "e.g. Freelance work"), g.name));
    };
    const viaBox = (label, value, placeholder) => { if (value === "none") f.push(fieldHtml(label, "via", textHtml("via", d.via, placeholder))); };
    f.push(fieldHtml("Amount (₹)", "amount", `<input data-field="amount" id="s-f-amount" type="text" inputmode="decimal" autocomplete="off" value="${p.amount ? Number(p.amount).toLocaleString("en-IN") : ""}" placeholder="e.g. 500 or 1.5 lakh">`));
    if (d.type === "spend") {
      f.push(fieldHtml("What for", "cat", selectHtml("cat", SPEND_OPTS.map((o) => ({ v: o.label, label: o.label })), d.cat, "Pick one"), g.cat));
      nameBox();
      f.push(fieldHtml("Paid from", "from", selectHtml("from", fromOptions(d), d.from)));
      viaBox("Paid with (optional)", d.from, "e.g. UPI wallet, Paytm");
    } else if (d.type === "income") {
      f.push(fieldHtml("What", "source", selectHtml("source", INCOME_SOURCES.map((x) => ({ v: x, label: x })), d.source), g.source));
      nameBox();
      f.push(fieldHtml("Goes into", "into", selectHtml("into", fromOptions(d), d.into)));
      viaBox("Where did it go? (optional)", d.into, "e.g. Wallet, Papa's account");
    } else if (d.type === "add") {
      f.push(fieldHtml("Into", "target", selectHtml("target", targetOptions(d), d.target, "Pick one"), g.target));
      nameBox();
      f.push(fieldHtml("Money from", "from", selectHtml("from", fromOptions(d), d.from)));
      viaBox("Where from? (optional)", d.from, "e.g. Salary, FD maturity, Gift");
    } else if (d.type === "set") {
      f.push(fieldHtml("Which one", "target", selectHtml("target", targetOptions(d), d.target, "Pick one"), g.target));
      nameBox();
    } else if (d.type === "loan") {
      f.push(fieldHtml("Which loan", "target", selectHtml("target", loanOptions(), d.target, "Pick one"), g.target));
      nameBox();
    }
    if (d.type === "spend" || d.type === "income" || d.type === "add") {
      f.push(fieldHtml("When", "when", selectHtml("when", [{ v: "0", label: "Today" }, { v: "1", label: "Yesterday" }, { v: "2", label: "2 days ago" }], String(d.when || 0))));
    }
    return `<div class="s-form">${f.join("")}</div>`;
  }
  function summaryHtml(p) {
    return `<div class="s-rows">${p.rows.map(([k, v]) => `<div class="s-kv"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>
        ${p.note ? `<div class="s-note">${esc(p.note)}</div>` : ""}
        ${p.blocked ? `<div class="s-blocked" role="status">${esc(p.blocked)}</div>` : ""}`;
  }
  // Amount typed: refresh the numbers in place, so the box keeps focus and the next tap on Save works
  function refreshSummary() {
    const wrap = root.querySelector("#s-sheet"), p = S.plan;
    if (!p || p.kind !== "confirm") return;
    const lk = LOOK[p.look] || LOOK.update;
    const big = wrap.querySelector(".s-big"), sum = wrap.querySelector(".s-sum"), btn = wrap.querySelector('[data-act="save"]');
    if (big) { big.className = "s-big c-" + lk.cls; big.textContent = lk.pre + p.big; }
    if (sum) sum.innerHTML = summaryHtml(p);
    if (btn) btn.disabled = !!p.blocked;
  }
  let sheetBusy = false;
  function renderSheet(focusField) {
    if (sheetBusy) return;
    sheetBusy = true;
    try { drawSheet(focusField); } finally { sheetBusy = false; }
  }
  function drawSheet(focusField) {
    const wrap = root.querySelector("#s-sheet");
    const p = S.plan;
    if (!p) { wrap.hidden = true; wrap.innerHTML = ""; return; }
    let body = "";
    if (p.kind === "confirm") {
      const lk = LOOK[p.look] || LOOK.update;
      const typeOpts = TYPE_LIST.map(([v, label]) => ({ v, label }));
      if (!p.draft) typeOpts.unshift({ v: "special", label: p.label });
      body = `
        <div class="s-check-head"><div class="s-badge ${lk.cls}" aria-hidden="true">${lk.sign}</div>
          <div class="s-typepick"><label id="s-sheet-title" for="s-f-type">What is it?</label>${selectHtml("type", typeOpts, p.draft ? p.draft.type : "special")}</div></div>
        <div class="s-big c-${lk.cls}">${esc(lk.pre + p.big)}</div>
        ${p.draft ? draftFormHtml(p) : ""}
        <div class="s-sum">${summaryHtml(p)}</div>
        <button type="button" class="s-btn s-btn-main" data-act="save"${p.blocked ? " disabled" : ""}>Yes, save it</button>
        <button type="button" class="s-btn s-btn-ghost" data-act="change">No, let me change it</button>`;
    } else if (p.kind === "ask") {
      body = `
        <h2 id="s-sheet-title" class="s-q">${esc(p.question)}</h2>
        <div class="${p.grid ? "s-opts-grid" : "s-opts"}">${p.options.map((o, i) => `<button type="button" class="s-opt" data-act="opt" data-i="${i}">${esc(o.label)}</button>`).join("")}</div>
        <button type="button" class="s-btn s-btn-text" data-act="close">Cancel</button>`;
    } else if (p.kind === "answer") {
      const max = Math.max(1, ...p.bars.map((b) => b.value));
      body = `
        <h2 id="s-sheet-title" class="s-q">${esc(p.text)}</h2>
        ${p.sub ? `<div class="s-muted s-sub">${esc(p.sub)}</div>` : ""}
        ${p.bars.length ? `<div class="s-bars">${p.bars.map((b) => `<div class="s-barrow"><span>${esc(b.label)}</span><div class="s-bar"><div style="width:${Math.round(b.value / max * 100)}%"></div></div><strong>${esc(money(b.value))}</strong></div>`).join("")}</div>` : ""}
        <button type="button" class="s-btn s-btn-main" data-act="close">OK</button>`;
    } else {
      body = `
        <h2 id="s-sheet-title" class="s-q">${esc(p.title)}</h2>
        <div class="s-muted s-sub">${esc(p.text)}</div>
        <button type="button" class="s-btn s-btn-main" data-act="close">OK</button>`;
    }
    wrap.innerHTML = `<div class="s-sheet" role="dialog" aria-modal="true" aria-labelledby="s-sheet-title">
      ${p.heard ? `<div class="s-heard">You said: “${esc(p.heard)}”</div>` : ""}${body}</div>`;
    wrap.hidden = false;
    const focusEl = focusField ? wrap.querySelector(`[data-field="${focusField}"]`) : null;
    const first = focusEl || wrap.querySelector("select, button");
    if (first) first.focus({ preventScroll: true });
  }
  // A dropdown or the amount changed: rebuild the card from the updated draft
  function onFieldChange(e) {
    const el = e.target.closest("#s-sheet [data-field]");
    if (sheetBusy || !el || !S.plan || S.plan.kind !== "confirm") return;
    const f = el.dataset.field, v = el.value;
    if (TEXT_FIELDS.has(f)) {
      // handled as you type (onTextInput); a change on blur only matters if it differs
      if (!S.plan.draft || textValue(f, v) === draftText(S.plan.draft, f)) return;
    }
    const ctx = S.plan.ctx || { t: normalize(S.plan.heard || ""), raw: S.plan.heard || "", amt: S.plan.amount || 0, when: 0 };
    let d;
    if (f === "type") {
      if (v === "special" || (S.plan.draft && S.plan.draft.type === v)) return;
      d = draftFor(v, ctx, S.plan.draft || { amount: Math.round(Number(S.plan.amount) || ctx.amt || 0), when: ctx.when || 0 });
    } else {
      if (!S.plan.draft) return;
      d = Object.assign({}, S.plan.draft, { guessed: Object.assign({}, S.plan.draft.guessed) });
      if (TEXT_FIELDS.has(f)) { d[f] = textValue(f, v); if (f === "name") { d.nameTouched = true; d.guessed.name = false; } }
      else if (f === "when") d.when = Number(v) || 0;
      else { d[f] = v; d.guessed[f] = false; }
      if (f === "target" && d.type === "add") d.from = defaultFrom(d, ctx.t);
      // a new pick gets a fresh suggested name, unless you've typed one
      if ((f === "target" || f === "cat" || f === "source") && !d.nameTouched) { d.name = defaultNameFor(d, ctx.t); d.guessed.name = false; }
    }
    const next = draftPlan(d);
    next.heard = S.plan.heard;
    next.ctx = ctx;
    S.plan = next;
    renderSheet(f);
  }
  const TEXT_FIELDS = new Set(["amount", "name", "via"]);
  const textValue = (f, v) => (f === "amount" ? (parseAmount(String(v).toLowerCase()) || 0) : String(v));
  const draftText = (d, f) => (f === "amount" ? (d.amount || 0) : String(d[f] || ""));
  function onTextInput(e) {
    const el = e.target.closest("#s-sheet input[data-field]");
    if (sheetBusy || !el || !TEXT_FIELDS.has(el.dataset.field) || !S.plan || !S.plan.draft) return;
    const f = el.dataset.field;
    const d = Object.assign({}, S.plan.draft, { guessed: Object.assign({}, S.plan.draft.guessed) });
    d[f] = textValue(f, el.value);
    if (f === "name") {
      d.nameTouched = true;
      if (d.guessed.name) {
        d.guessed.name = false;
        const box = el.closest(".s-f");
        if (box) { box.classList.remove("s-guess"); const em = box.querySelector("label em"); if (em) em.remove(); }
      }
    }
    const next = draftPlan(d);
    next.heard = S.plan.heard;
    next.ctx = S.plan.ctx;
    S.plan = next;
    refreshSummary();
  }
  function renderListening() {
    const el = root.querySelector("#s-listen");
    if (!S.listening) { el.hidden = true; el.innerHTML = ""; return; }
    el.innerHTML = `
      <div class="s-listen-inner" role="dialog" aria-modal="true" aria-label="Listening">
        <h2>I'm listening…</h2>
        <div class="s-mic-big"><div class="s-ring"></div><div class="s-mic-core">${MIC_SVG}</div></div>
        <div class="s-transcript" aria-live="polite">${esc(S.transcript ? "“" + S.transcript + "”" : "Say what happened, like “spent 500 on petrol”")}</div>
        <button type="button" class="s-btn s-btn-main" data-act="stop">I'm done</button>
        <button type="button" class="s-btn s-btn-ghost" data-act="cancel-voice">Cancel</button>
        <div class="s-muted">Your browser turns your voice into text.</div>
      </div>`;
    el.hidden = false;
  }
  function showToast(text, withUndo) {
    const el = root.querySelector("#s-toast");
    clearTimeout(S.toastTimer);
    el.innerHTML = `<span>${esc(text)}</span>${withUndo ? '<button type="button" data-act="undo">Undo</button>' : ""}`;
    el.hidden = false;
    S.toastTimer = setTimeout(() => { el.hidden = true; }, withUndo ? 9000 : 2500);
  }

  /* ---------------- actions ---------------- */
  function handle(text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    let plan;
    try { plan = understand(clean); } catch (e) { console.error(e); plan = info("Sorry, I got confused.", "Try saying it a different way."); }
    plan.heard = clean;
    showPlan(plan);
  }
  function onClick(e) {
    const b = e.target.closest("[data-act]");
    if (!b || !root.contains(b)) return;
    const act = b.dataset.act;
    if (act === "chip") handle(b.dataset.text);
    else if (act === "mic") startVoice();
    else if (act === "stop") stopVoice(false);
    else if (act === "cancel-voice") stopVoice(true);
    else if (act === "save" && S.plan && S.plan.kind === "confirm" && !S.plan.blocked) commit(S.plan);
    else if (act === "change") {
      const heard = S.plan ? S.plan.heard : "";
      S.plan = null; renderSheet();
      const inp = root.querySelector("#s-input");
      inp.value = heard; inp.focus();
    } else if (act === "close") { S.plan = null; renderSheet(); }
    else if (act === "opt" && S.plan && S.plan.options) {
      const o = S.plan.options[Number(b.dataset.i)];
      const heard = S.plan.heard;
      if (o) { const next = o.plan(); next.heard = heard; next.ctx = S.plan.ctx; showPlan(next); }
    } else if (act === "undo") { root.querySelector("#s-toast").hidden = true; undo(); }
    else if (act === "list") { S.view = S.view === "list" ? "home" : "list"; renderMain(); root.querySelector("#s-main").scrollTop = 0; }
    else if (act === "say") {
      if (!b.dataset.text) return;
      const inp = root.querySelector("#s-input");
      inp.value = b.dataset.text; inp.focus();
      const pos = b.dataset.text.indexOf("  ");
      if (pos >= 0) { inp.value = b.dataset.text.replace("  ", " "); inp.setSelectionRange(pos + 1, pos + 1); }
    } else if (act === "signout") { if (window.VaultCloud) window.VaultCloud.signOut(); }
    else if (act === "signin") { if (window.VaultCloud) window.VaultCloud.leaveDemo(); }
    else if (act === "detailed") exitSimple();
    else if (act === "sample") {
      Promise.resolve(loadSeed()).then(() => { if (document.body.classList.contains("simple-mode")) renderMain(); });
    }
  }
  function onKey(e) {
    if (e.key === "Enter" && e.target.matches && e.target.matches("#s-sheet input[data-field]")) {
      e.preventDefault();
      if (S.plan && S.plan.kind === "confirm" && !S.plan.blocked) commit(S.plan);
      return;
    }
    if (e.key !== "Escape") return;
    if (S.listening) stopVoice(true);
    else if (S.plan) { S.plan = null; renderSheet(); }
  }

  /* ---------------- switching modes ---------------- */
  // The Simple/Detailed choice is saved in your account (js/cloud.js), never in the browser
  function setMode(m) { if (window.VaultCloud) window.VaultCloud.setPref("mode", m); }
  function enterSimple(silent) {
    if (!root.firstChild) buildShell();
    document.body.classList.add("simple-mode");
    document.body.classList.remove("drawer-open");
    root.hidden = false;
    S.view = "home"; S.plan = null;
    try { if (typeof applyGoldRate === "function") applyGoldRate(); } catch (e) { console.warn(e); }
    renderMain(); renderSheet(); renderListening();
    if (silent !== true) setMode("simple");
    window.scrollTo(0, 0);
  }
  function exitSimple(silent) {
    if (S.listening) stopVoice(true);
    document.body.classList.remove("simple-mode");
    root.hidden = true;
    if (silent !== true) setMode("detailed");
    try { renderAll(); } catch (e) { console.warn(e); }
  }

  function init() {
    root = document.getElementById("simple-app");
    if (!root) return;
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKey);
    root.addEventListener("change", onFieldChange);
    root.addEventListener("input", onTextInput);
    ["btn-simple-mode", "btn-simple-mode-mobile"].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.addEventListener("click", () => enterSimple(false));
    });
    // Which mode to open in comes from your account, after sign-in (js/cloud.js)
  }

  // Exposed for tests and for the detailed app
  window.VaultSimple = { understand, parseAmount, guessType: (x) => guessType(normalize(x)), enter: enterSimple, exit: exitSimple, handle, commit, undo, state: S,
    refresh: () => { if (root && root.firstChild && document.body.classList.contains("simple-mode")) renderMain(); } };
  document.addEventListener("DOMContentLoaded", init);
})();
