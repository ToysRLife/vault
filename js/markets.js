/* Silver by weight and mutual funds by units, valued at today's prices (like js/gold.js).
 *
 * Silver: the weight is read from the holding's notes ("1 kg", "500 g 925", "10 tola"), purity from
 * "999"/"925"/"900"/"800" (default 999, or 925 for jewellery). Today's rate = international silver
 * price in rupees (the same daily feed gold uses) + India's import duty (15% since 13 May 2026, editable),
 * or your own rate per gram. Holdings count as silver when their category or name says "silver".
 *
 * Mutual funds: a holding whose notes have the fund's ISIN (12 characters starting INF, on your
 * statement or the fund's page) and the units you hold ("125.5 units INF879O01027") is valued at the
 * latest NAV from mf.captnemo.in (free, public, CORS-enabled, keeps no logs).
 *
 * Prices are kept with your settings (appData.gold_rate.silver and .funds) so they show offline too.
 * Nothing about you is sent anywhere: these are plain downloads of public prices.
 *
 * Uses app.js globals: appData, saveAll, escapeHtml, fmtINR, isSavingsCategory,
 * syncInvestmentBalancesFromHoldings, renderAll, toast.
 */
(function () {
  "use strict";

  const OZ_GRAMS = 31.1034768;
  const STALE_MS = 6 * 60 * 60 * 1000;
  const RETRY_MS = 10 * 60 * 1000;
  const SILVER_DUTY = 15;                       // India customs duty on silver from 13 May 2026: 10% BCD + 5% AIDC
  const ISIN_RE = /\b(INF[0-9A-Z]{9})\b/i;
  const UNITS_RE = /(\d[\d,]*(?:\.\d+)?)\s*(?:units?|u)\b/i;
  const FINENESS = { "9999": 0.9999, "999": 0.999, "925": 0.925, "900": 0.9, "800": 0.8 };

  function store() {
    if (!appData.gold_rate || typeof appData.gold_rate !== "object" || Array.isArray(appData.gold_rate)) appData.gold_rate = {};
    const g = appData.gold_rate;
    if (!g.silver || typeof g.silver !== "object") g.silver = {};
    if (!g.funds || typeof g.funds !== "object") g.funds = {};
    const s = g.silver;
    if (s.duty_pct === undefined || s.duty_pct === "" || isNaN(Number(s.duty_pct))) s.duty_pct = SILVER_DUTY;
    return g;
  }
  const silverState = () => store().silver;
  const fundState = () => store().funds;

  /* ---------- silver ---------- */
  function isSilverHolding(h) {
    if (!h || (typeof isSavingsCategory === "function" && isSavingsCategory(h.category))) return false;
    if (window.VaultGold && window.VaultGold.isGoldHolding(h)) return false;     // gold wins
    if (ISIN_RE.test(String(h.notes || ""))) return false;                     // a silver ETF or fund: priced by NAV (below)
    return /silver/i.test(String(h.category || "")) || /\bsilver\b/i.test(String(h.entity || ""));
  }
  // { grams, fineness } for a silver holding whose name or notes give a weight, else null
  function parseSilver(h) {
    if (!isSilverHolding(h)) return null;
    const text = (String(h.entity || "") + " " + String(h.notes || "")).toLowerCase();
    const w = window.VaultGold ? window.VaultGold.gramsIn(text, false) : { grams: 0, count: 0 };
    if (!w.count || !(w.grams > 0)) return null;
    const f = text.match(/\b(9999|999|925|900|800)\b/);
    const fineness = f ? FINENESS[f[1]] : (/\b(jewel|jewellery|jewelry|ornaments?|anklets?|payal|chains?|bangles?|rings?)\b/.test(text) ? 0.925 : 0.999);
    return { grams: w.grams, fineness };
  }
  // Rate per gram of fine (999) silver in use now: your rate if set, else international + duty, or 0
  function silverRate() {
    const s = silverState();
    if (Number(s.manual) > 0) return Number(s.manual);
    if (Number(s.intl) > 0) return Math.round(Number(s.intl) * (1 + (Number(s.duty_pct) || 0) / 100) * 100) / 100;
    return 0;
  }
  function applySilver() {
    const r = silverRate();
    if (!r) return 0;
    let changed = 0;
    (appData.investments || []).forEach((h) => {
      const p = parseSilver(h);
      if (!p) return;
      const value = Math.round(p.grams * p.fineness / 0.999 * r);
      if (Math.abs((Number(h.current_value_lakh) || 0) * 100000 - value) > 1) { h.current_value_lakh = value / 100000; changed++; }
    });
    return changed;
  }
  function silverUrls() {
    const day = (offset) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);
    const base = "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@";
    return [
      base + day(0) + "/v1/currencies/xag.min.json",
      base + day(1) + "/v1/currencies/xag.min.json",
      "https://latest.currency-api.pages.dev/v1/currencies/xag.min.json",
      base + "latest/v1/currencies/xag.min.json"
    ];
  }
  async function getJSON(url, ms = 8000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
      if (!res.ok) return { status: res.status, json: null };
      return { status: res.status, json: await res.json() };
    } finally { clearTimeout(timer); }
  }
  let silverInflight = null;
  function refreshSilver(force) {
    const s = silverState();
    if (!(appData.investments || []).some(isSilverHolding)) return Promise.resolve(false);
    if (!force && s.fetched_at && Date.now() - s.fetched_at < STALE_MS) return Promise.resolve(false);
    if (!force && s.tried_at && Date.now() - s.tried_at < RETRY_MS) return Promise.resolve(false);
    if (silverInflight) return silverInflight;
    silverInflight = (async () => {
      for (const url of silverUrls()) {
        try {
          const { json } = await getJSON(url);
          const perGram = Number(json && json.xag && json.xag.inr) / OZ_GRAMS;
          if (!(perGram > 10 && perGram < 20000)) continue;
          s.intl = Math.round(perGram * 100) / 100;
          s.price_date = String(json.date || "");
          s.fetched_at = Date.now();
          s.error = "";
          return true;
        } catch (e) { /* try the next address */ }
      }
      s.error = "offline";
      s.tried_at = Date.now();
      return false;
    })();
    return silverInflight.finally(() => { silverInflight = null; });
  }

  /* ---------- mutual funds ---------- */
  // { isin, units } when the notes (or name) give both, else null
  function parseFund(h) {
    if (!h || (typeof isSavingsCategory === "function" && isSavingsCategory(h.category))) return null;
    const text = String(h.notes || "") + " " + String(h.entity || "");
    const i = text.match(ISIN_RE);
    if (!i) return null;
    const u = text.match(UNITS_RE);
    const units = u ? parseFloat(u[1].replace(/,/g, "")) : NaN;
    return { isin: i[1].toUpperCase(), units: units > 0 ? units : null };
  }
  /* ---------- gold and silver ETFs and funds (GOLDBEES, SILVERBEES, gold FoFs): priced by NAV, shown on the Gold / Silver cards ---------- */
  const MULTI_RE = /\b(multi|asset allocation|balanced|hybrid|dynamic)\b/i;
  // "Gold", "Silver" or "" from a fund's name (yours or AMFI's); a fund holding both, or a multi-asset fund, is neither
  function metalOfText(text) {
    const t = String(text || "").toLowerCase();
    if (MULTI_RE.test(t)) return "";
    const gold = /\bgold\b|goldbees/.test(t), silver = /\bsilver\b|silverbees/.test(t);
    return gold && !silver ? "Gold" : silver && !gold ? "Silver" : "";
  }
  // The metal of a holding priced by NAV: its category if that's Gold or Silver, else its name or AMFI name
  function metalOf(h) {
    const p = parseFund(h);
    if (!p) return "";
    const cat = String(h.category || "").trim();
    if (/^gold$/i.test(cat)) return "Gold";
    if (/silver/i.test(cat)) return "Silver";
    const n = navFor(p.isin);
    return metalOfText(String(h.entity || "") + " " + (n ? n.name : ""));
  }
  // The category to file a gold or silver fund under: Gold, or your own silver category if you have one, else "Silver"
  function metalCategoryName(metal) {
    if (metal !== "Silver") return "Gold";
    const own = typeof investmentCategories === "function" ? investmentCategories().find((c) => /silver/i.test(c.name || "")) : null;
    return own ? own.name : "Silver";
  }
  const inMetalCategory = (h, metal) => (metal === "Gold" ? /^gold$/i.test(String(h.category || "").trim()) : /silver/i.test(String(h.category || "")));
  function metalFunds(metal) {
    const rows = (appData.investments || []).filter((h) => metalOf(h) === metal);
    const value = rows.reduce((t, h) => t + Math.round((Number(h.current_value_lakh) || 0) * 100000), 0);
    return { rows, value, misfiled: rows.filter((h) => !inMetalCategory(h, metal)) };
  }
  // The ETF tile and the "filed under Equity" note for the Gold or Silver card
  function metalFundsHtml(metal) {
    const f = metalFunds(metal);
    if (!f.rows.length) return { tile: "", note: "", count: 0 };
    const names = f.rows.map((h) => escapeHtml(h.entity || "A fund"));
    const to = metalCategoryName(metal);
    const tile = `<div class="summary mk-etf"><span class="label">${metal} ETFs &amp; funds</span><span class="value">${escapeHtml(fmtINR(f.value))}</span><span class="meta">${f.rows.length === 1 ? names[0] : f.rows.length + " holdings"} · priced daily by NAV</span></div>`;
    const note = f.misfiled.length ? `<div class="mk-misfiled">${f.misfiled.map((h) => `<p class="muted small"><b>${escapeHtml(h.entity || "A fund")}</b>${h.owner ? " (" + escapeHtml(h.owner) + ")" : ""} is filed under ${escapeHtml(String(h.category || "no category"))}, so your plan counts it as ${/^equity$/i.test(String(h.category || "").trim()) ? "equity (taxed and spent like shares)" : "that"}. <button type="button" class="btn ghost btn-sm" data-mk-move="${escapeHtml(String(h.id))}" data-to="${escapeHtml(to)}">Move to ${escapeHtml(to)}</button></p>`).join("")}</div>` : "";
    return { tile, note, count: f.rows.length };
  }
  function wireMetalFunds(card) {
    card.querySelectorAll("[data-mk-move]").forEach((b) => {
      b.onclick = () => {
        const h = (appData.investments || []).find((x) => String(x.id) === b.dataset.mkMove);
        if (!h) return;
        h.category = b.dataset.to;
        if (typeof toast === "function") toast("Moved " + (h.entity || "the fund") + " to " + b.dataset.to, "ok");
        afterChange();
      };
    });
  }

  // Latest NAV we have for a fund: { nav, date } (or null)
  function navFor(isin) {
    const n = fundState()[String(isin || "").toUpperCase()];
    return n && Number(n.nav) > 0 ? { nav: Number(n.nav), date: String(n.date || ""), name: String(n.name || "") } : null;
  }
  // The fund's notes with a new number of units: replaces its one "… units", or adds one. null if the units are in the name.
  function notesWithUnits(h, units) {
    const notes = String(h.notes || "");
    if (UNITS_RE.test(String(h.entity || ""))) return null;
    const total = (+Number(units).toFixed(3)) + " units";
    if (UNITS_RE.test(notes)) return notes.replace(UNITS_RE, total);
    return total + (notes.trim() ? " " + notes.trim() : "");
  }
  function applyFunds() {
    const navs = fundState();
    let changed = 0;
    (appData.investments || []).forEach((h) => {
      const p = parseFund(h);
      if (!p || !p.units) return;
      const n = navs[p.isin];
      if (!n || !(Number(n.nav) > 0)) return;
      const value = Math.round(p.units * Number(n.nav));
      if (Math.abs((Number(h.current_value_lakh) || 0) * 100000 - value) > 1) { h.current_value_lakh = value / 100000; changed++; }
    });
    return changed;
  }
  let fundsInflight = null;
  function refreshFunds(force) {
    const navs = fundState();
    const isins = Array.from(new Set((appData.investments || []).map(parseFund).filter((p) => p).map((p) => p.isin))).slice(0, 60);
    const due = isins.filter((isin) => {
      const n = navs[isin];
      if (force || !n) return true;
      if (n.fetched_at && Date.now() - n.fetched_at < STALE_MS) return false;
      if (n.tried_at && Date.now() - n.tried_at < RETRY_MS) return false;
      return true;
    });
    if (!due.length) return Promise.resolve(false);
    if (fundsInflight) return fundsInflight;
    fundsInflight = (async () => {
      let updated = false;
      const queue = due.slice();
      const worker = async () => {
        while (queue.length) {
          const isin = queue.shift();
          const prev = navs[isin] || {};
          try {
            const { status, json } = await getJSON("https://mf.captnemo.in/nav/" + encodeURIComponent(isin), 10000);
            const nav = Number(json && json.nav);
            if (nav > 0) {
              navs[isin] = { nav, date: String(json.date || ""), name: String(json.name || ""), fetched_at: Date.now(), error: "" };
              updated = true;
            } else {
              navs[isin] = Object.assign({}, prev, { tried_at: Date.now(), error: status === 404 ? "not-found" : "no-price" });
            }
          } catch (e) {
            navs[isin] = Object.assign({}, prev, { tried_at: Date.now(), error: "offline" });
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      return updated;
    })();
    return fundsInflight.finally(() => { fundsInflight = null; });
  }

  /* ---------- after any change: re-value, sync Future rows, save, redraw ---------- */
  function afterChange() {
    applySilver();
    applyFunds();
    try { syncInvestmentBalancesFromHoldings(false); } catch (e) { console.warn(e); }
    saveAll();
    if (document.body.classList.contains("simple-mode")) { if (window.VaultSimple && window.VaultSimple.refresh) window.VaultSimple.refresh(); }
    else { try { renderAll(); } catch (e) { console.warn(e); } }
  }
  function apply() { return applySilver() + applyFunds(); }

  /* ---------- cards on the Investments tab: key numbers only ---------- */
  const rs = (n) => "₹" + (Math.round(Number(n) * 100) / 100).toLocaleString("en-IN");
  const weight = (g) => (g >= 1000 ? (+((g / 1000).toFixed(3))).toLocaleString("en-IN") + " kg" : (+Number(g).toFixed(1)).toLocaleString("en-IN") + " g");
  function stamp(ms) { return ms ? new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""; }
  const keepOpen = (card) => !!(card.querySelector("details") || {}).open;

  function renderSilverCard() {
    const card = document.getElementById("silver-card");
    if (!card) return;
    const rows = (appData.investments || []).filter(isSilverHolding);
    const etf = metalFundsHtml("Silver");
    if (!rows.length && !etf.count) { card.hidden = true; card.innerHTML = ""; return; }
    if (!rows.length) {            // only ETFs or funds: no weight or rate to show
      card.hidden = false;
      card.innerHTML = `
      <div class="card-head"><h3>Silver</h3><span class="card-sub">Silver ETFs and funds, valued at their daily NAV</span></div>
      <div class="summary-row">${etf.tile}</div>${etf.note}`;
      wireMetalFunds(card);
      return;
    }
    const s = silverState(), r = silverRate();
    const parsed = rows.map((h) => ({ h, p: parseSilver(h) }));
    const grams = parsed.reduce((t, x) => t + (x.p ? x.p.grams : 0), 0);
    const value = rows.reduce((t, h) => t + Math.round((Number(h.current_value_lakh) || 0) * 100000), 0);
    const missing = parsed.filter((x) => !x.p).map((x) => escapeHtml(x.h.entity || "A silver holding"));
    const open = keepOpen(card);
    card.hidden = false;
    card.innerHTML = `
      <div class="card-head"><h3>Silver</h3><span class="card-sub">Weight is read from each silver holding's notes, e.g. “1 kg 999” or “500 g 925”</span></div>
      <div class="summary-row">
        <div class="summary"><span class="label">Total silver</span><span class="value">${grams ? weight(grams) : "—"}</span></div>
        <div class="summary"><span class="label">Worth today</span><span class="value">${escapeHtml(fmtINR(value))}</span></div>
        ${etf.tile}
        <div class="summary"><span class="label">Rate per gram · 999</span><span class="value">${r ? rs(r) : "—"}</span></div>
      </div>
      ${etf.note}
      ${missing.length ? `<p class="muted small">${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} no weight in the notes, so the value is as typed. Add e.g. “1 kg 999” to value it by weight.</p>` : ""}
      <p class="muted small">${Number(s.manual) > 0 ? `Using <b>your rate</b> ${rs(s.manual)}/g for 999 silver.`
        : s.intl ? `International silver price for ${escapeHtml(s.price_date || "today")} is ${rs(s.intl)}/g; plus ${escapeHtml(String(s.duty_pct))}% India import duty = <b>${rs(r)}/g</b> for 999. Checked ${escapeHtml(stamp(s.fetched_at))}.`
        : "Couldn't get today's silver price (no internet?). Silver values stay as typed until a rate is available."}</p>
      <details class="gold-settings"${open ? " open" : ""}>
        <summary>Silver price settings</summary>
        <div class="gold-controls">
          <button type="button" class="btn ghost" data-mk="silver-refresh">↻ Get today's price</button>
          <label class="gold-field">Import duty %<input type="number" data-mk="silver-duty" min="0" max="50" step="0.5" value="${escapeHtml(String(s.duty_pct))}"></label>
          <label class="gold-field">Your rate for 999 silver (₹/g)<input type="number" data-mk="silver-manual" min="10" step="0.01" placeholder="e.g. 110" value="${Number(s.manual) > 0 ? s.manual : ""}"></label>
          <button type="button" class="btn ghost" data-mk="silver-use-manual">Use my rate</button>
          ${Number(s.manual) > 0 ? '<button type="button" class="btn ghost" data-mk="silver-use-live">Use online price</button>' : ""}
        </div>
      </details>`;
    wireMetalFunds(card);
    const q = (k) => card.querySelector(`[data-mk="${k}"]`);
    q("silver-refresh").onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Getting today's price…";
      const ok = await refreshSilver(true);
      if (typeof toast === "function") toast(ok ? "Silver price updated" : "Couldn't reach the silver price service", ok ? "ok" : "warn");
      afterChange();
    };
    q("silver-duty").onchange = (e) => { const v = Number(e.target.value); if (!(v >= 0 && v <= 50)) return; silverState().duty_pct = v; afterChange(); };
    q("silver-use-manual").onclick = () => {
      const v = Number(q("silver-manual").value);
      if (!(v >= 10 && v <= 20000)) { if (typeof toast === "function") toast("Enter the rate per gram for 999 silver, e.g. 110", "warn"); return; }
      silverState().manual = Math.round(v * 100) / 100; afterChange();
    };
    const live = q("silver-use-live");
    if (live) live.onclick = () => { delete silverState().manual; refreshSilver(false).finally(afterChange); };
  }

  function renderFundsCard() {
    const card = document.getElementById("funds-card");
    if (!card) return;
    const all = (appData.investments || []).map((h) => ({ h, p: parseFund(h) })).filter((x) => x.p);
    if (!all.length) {
      // No fund is set up for daily prices yet: one line showing how, only if there are equity holdings
      const eq = (appData.investments || []).some((h) => /^equity$/i.test(String(h.category || "").trim()));
      card.hidden = !eq;
      card.innerHTML = eq ? `<div class="card-head"><h3>Mutual funds</h3></div><p class="muted small">To value a fund at today's price, add its units and ISIN to the holding's notes, e.g. “125.5 units INF879O01027”. The ISIN (12 characters starting INF) is on your statement or the fund's page.</p>` : "";
      return;
    }
    const navs = fundState();
    const priced = all.filter((x) => x.p.units && navs[x.p.isin] && Number(navs[x.p.isin].nav) > 0);
    const dates = priced.map((x) => navs[x.p.isin].date).filter(Boolean).sort();
    const noUnits = all.filter((x) => !x.p.units).map((x) => escapeHtml(x.h.entity || x.p.isin));
    const notFound = all.filter((x) => x.p.units && navs[x.p.isin] && navs[x.p.isin].error === "not-found" && !(Number(navs[x.p.isin].nav) > 0)).map((x) => escapeHtml(x.h.entity || x.p.isin));
    const offline = all.some((x) => x.p.units && (!navs[x.p.isin] || (!(Number(navs[x.p.isin].nav) > 0) && navs[x.p.isin].error === "offline")));
    const fetched = priced.map((x) => navs[x.p.isin].fetched_at || 0).sort((a, b) => b - a)[0] || 0;
    // Totals for a set of funds: value, what went in, and the gain on the funds that have an Invested amount
    const totals = (list) => {
      let value = 0, inv = 0, valueWithInv = 0;
      list.forEach((x) => {
        const v = Math.round((Number(x.h.current_value_lakh) || 0) * 100000);
        value += v;
        if (x.h.invested_lakh !== "" && x.h.invested_lakh != null && !isNaN(Number(x.h.invested_lakh))) { inv += Number(x.h.invested_lakh) * 100000; valueWithInv += v; }
      });
      const gain = valueWithInv - inv;
      return { value, inv, gain, pct: inv > 0 ? gain / inv * 100 : null };
    };
    const gainText = (t) => t.inv > 0 ? `<span class="${t.gain >= 0 ? "gain-pos" : "gain-neg"}">${t.gain >= 0 ? "+" : "−"}${escapeHtml(fmtINR(Math.abs(t.gain)))} (${t.pct >= 0 ? "+" : "−"}${Math.abs(t.pct).toFixed(1)}%)</span>` : "—";
    const all_t = totals(all);
    // One tile per account (each fund's Owner, e.g. Self or HUF), when funds are in more than one
    const byOwner = new Map();
    all.forEach((x) => { const k = String(x.h.owner || "").trim(); if (!byOwner.has(k)) byOwner.set(k, []); byOwner.get(k).push(x); });
    const owners = Array.from(byOwner.keys()).sort((a, b) => (a === "") - (b === "") || totals(byOwner.get(b)).value - totals(byOwner.get(a)).value);
    const accountTiles = owners.length > 1 || (owners.length === 1 && owners[0] !== "") ? `
      <div class="summary-row mf-accounts">${owners.map((k) => {
        const list = byOwner.get(k), t = totals(list);
        return `<div class="summary" data-mf-owner="${escapeHtml(k)}"><span class="label">${k ? escapeHtml(k) : "No owner set"} · ${list.length} fund${list.length === 1 ? "" : "s"}</span><span class="value">${escapeHtml(fmtINR(t.value))}</span>${t.inv > 0 ? `<span class="meta">Invested ${escapeHtml(fmtINR(t.inv))}</span><span class="meta">${gainText(t)}</span>` : `<span class="meta">No Invested amounts yet</span>`}</div>`;
      }).join("")}</div>
      <p class="muted small">Accounts come from each fund's Owner on the Investments tab.</p>` : "";
    card.hidden = false;
    card.innerHTML = `
      <div class="card-head"><h3>Mutual funds</h3><span class="card-sub">Units and ISIN are read from each fund's notes, e.g. “125.5 units INF879O01027”</span></div>
      <div class="summary-row">
        <div class="summary"><span class="label">Worth today</span><span class="value">${escapeHtml(fmtINR(all_t.value))}</span><span class="meta">${priced.length} of ${all.length} funds at today's price</span></div>
        <div class="summary"><span class="label">Invested</span><span class="value">${all_t.inv > 0 ? escapeHtml(fmtINR(all_t.inv)) : "—"}</span></div>
        <div class="summary"><span class="label">Gain</span><span class="value">${gainText(all_t)}</span></div>
        <div class="summary"><span class="label">Latest NAV</span><span class="value">${dates.length ? escapeHtml(dates[dates.length - 1]) : "—"}</span></div>
      </div>
      ${accountTiles}
      ${noUnits.length ? `<p class="muted small">${noUnits.join(", ")}: add the units you hold to the notes, e.g. “125.5 units”.</p>` : ""}
      ${notFound.length ? `<p class="muted small">No price found for ${notFound.join(", ")}: check the ISIN (12 characters starting INF).</p>` : ""}
      ${offline ? `<p class="muted small">Couldn't reach the fund price service (no internet?). Values stay as they were.</p>` : ""}
      <p class="muted small">NAVs from mf.captnemo.in (AMFI data)${fetched ? `, checked ${escapeHtml(stamp(fetched))}` : ""}. <button type="button" class="btn ghost btn-sm" data-mk="funds-refresh">↻ Refresh prices</button></p>`;
    card.querySelector('[data-mk="funds-refresh"]').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Getting today's prices…";
      const ok = await refreshFunds(true);
      if (typeof toast === "function") toast(ok ? "Fund prices updated" : "Couldn't get fund prices", ok ? "ok" : "warn");
      afterChange();
    };
  }

  // Value from saved prices first, then check for newer ones. With sign-in (js/cloud.js) this runs once your data has loaded.
  function start() {
    if (typeof appData === "undefined") return;
    store();
    if (apply()) { try { syncInvestmentBalancesFromHoldings(false); } catch (e) { /* ignore */ } saveAll(); }
    Promise.all([refreshSilver(false), refreshFunds(false)]).then(([a, b]) => { if (a || b) afterChange(); });
  }

  window.VaultMarkets = { isSilverHolding, parseSilver, silverRate, parseFund, navFor, notesWithUnits, ISIN_RE, apply,
    metalOf, metalOfText, metalCategoryName, metalFunds, metalFundsHtml, wireMetalFunds, refreshSilver, refreshFunds, afterChange, start, renderSilverCard, renderFundsCard, store };
  window.renderSilverCard = renderSilverCard;
  window.renderFundsCard = renderFundsCard;
  document.addEventListener("DOMContentLoaded", () => { if (!window.VaultCloud) start(); });
})();
