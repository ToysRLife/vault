/* Gold by weight.
 *
 * Grams are read from each gold holding's notes ("50 g", "2 tola", "12 units"
 * for SGB) with purity from "22K"/"916" (default: 22K for ornaments, 24K for
 * SGB/coins/bars). Value = grams × today's rate for that purity.
 *
 * Today's rate = international gold price in rupees (daily feed on jsDelivr,
 * the CDN Vault already uses) + India's import duty (15% since 13 May 2026,
 * editable). Or the user types their jeweller's rate, which then wins.
 * Nothing about the user is sent anywhere: it's a plain download of a public price.
 *
 * Uses app.js globals: appData, saveAll, escapeHtml, fmtINR, isSavingsCategory,
 * syncInvestmentBalancesFromHoldings, renderAll.
 */
(function () {
  "use strict";

  const OZ_GRAMS = 31.1034768;
  const TOLA_GRAMS = 11.6638;
  const STALE_MS = 6 * 60 * 60 * 1000;
  const DEFAULT_DUTY = 15; // India customs duty on gold from 13 May 2026: 10% BCD + 5% AIDC
  const WEIGHT_RE = /(\d+(?:\.\d+)?)\s*(kgs?|kilograms?|g|gm|gms|grams?|gr|grm|grms|tolas?|units?)\b/g;
  const HALLMARK = { "999": 24, "995": 24, "916": 22, "875": 21, "750": 18, "585": 14 };

  function state() {
    if (!appData.gold_rate || typeof appData.gold_rate !== "object" || Array.isArray(appData.gold_rate)) appData.gold_rate = {};
    const g = appData.gold_rate;
    if (g.duty_pct === undefined || g.duty_pct === "" || isNaN(Number(g.duty_pct))) g.duty_pct = DEFAULT_DUTY;
    return g;
  }

  function isGoldHolding(h) {
    if (!h || (typeof isSavingsCategory === "function" && isSavingsCategory(h.category))) return false;
    if (/\bINF[0-9A-Z]{9}\b/i.test(String(h.notes || ""))) return false;   // a gold mutual fund: priced by NAV (js/markets.js)
    return /^gold$/i.test(String(h.category || "").trim()) || /\b(gold|sgb|sovereign)\b/i.test(String(h.entity || ""));
  }

  // Total grams in a piece of text: "50 g", "25g + 30 gms", "2 tola", "1.5 kg", "12 units" (SGB only)
  function gramsIn(text, allowUnits) {
    const t = String(text || "").toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1");
    let grams = 0, count = 0, m;
    WEIGHT_RE.lastIndex = 0;
    while ((m = WEIGHT_RE.exec(t))) {
      const n = parseFloat(m[1]), u = m[2];
      if (/^unit/.test(u)) { if (!allowUnits) continue; grams += n; }
      else if (/^(kg|kilo)/.test(u)) grams += n * 1000;
      else if (/^tola/.test(u)) grams += n * TOLA_GRAMS;
      else grams += n;
      count++;
    }
    return { grams: Math.round(grams * 1000) / 1000, count };
  }

  // { grams, karat } for a gold holding whose name or notes mention a weight, else null
  function parseGold(h) {
    if (!isGoldHolding(h)) return null;
    const text = (String(h.entity || "") + " " + String(h.notes || "")).toLowerCase();
    const bond = /\b(sgb|sovereign|bonds?)\b/.test(text);
    const w = gramsIn(text, bond);
    if (!w.count || !(w.grams > 0)) return null;
    let karat = null;
    const k = text.match(/\b(24|23|22|21|20|18|14)\s*(k|kt|karat|carat|ct)\b/);
    if (k) karat = Number(k[1]);
    else {
      const hm = text.match(/\b(999|995|916|875|750|585)\b/);
      if (hm) karat = HALLMARK[hm[1]];
    }
    if (!karat) karat = bond || /\b(coins?|bars?|biscuits?|digital)\b/.test(text) ? 24 : 22;
    return { grams: w.grams, karat };
  }

  // Indian 24K rate per gram in use right now (your rate if you set one, else live + duty), or 0
  function rate24() {
    const g = state();
    if (Number(g.manual24) > 0) return Number(g.manual24);
    if (Number(g.intl24) > 0) return Math.round(Number(g.intl24) * (1 + (Number(g.duty_pct) || 0) / 100));
    return 0;
  }
  const rateFor = (karat) => Math.round(rate24() * karat / 24);

  // Re-value every gold holding that has grams. Returns how many changed.
  function applyGoldRate() {
    const r = rate24();
    if (!r) return 0;
    let changed = 0;
    (appData.investments || []).forEach((h) => {
      const p = parseGold(h);
      if (!p) return;
      const value = Math.round(p.grams * r * p.karat / 24);
      if (Math.abs((Number(h.current_value_lakh) || 0) * 100000 - value) > 1) {
        h.current_value_lakh = value / 100000;
        changed++;
      }
    });
    return changed;
  }

  function summary() {
    const rows = (appData.investments || []).filter(isGoldHolding).map((h) => {
      const p = parseGold(h);
      return { h, grams: p ? p.grams : null, karat: p ? p.karat : null, value: Math.round((Number(h.current_value_lakh) || 0) * 100000) };
    });
    const grams = rows.reduce((s, r) => s + (r.grams || 0), 0);
    const value = rows.reduce((s, r) => s + r.value, 0);
    const g = state();
    return { rows, grams: Math.round(grams * 1000) / 1000, value, rate24: rate24(), rate22: rateFor(22),
      manual: Number(g.manual24) > 0, intl24: Number(g.intl24) || 0, duty: Number(g.duty_pct) || 0,
      priceDate: g.price_date || "", fetchedAt: g.fetched_at || 0, manualAt: g.manual_at || 0, error: g.error || "" };
  }

  /* ---------- today's price ---------- */
  function priceUrls() {
    const day = (offset) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);
    const base = "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@";
    return [
      base + day(0) + "/v1/currencies/xau.min.json",
      base + day(1) + "/v1/currencies/xau.min.json",
      "https://latest.currency-api.pages.dev/v1/currencies/xau.min.json",
      base + "latest/v1/currencies/xau.min.json"
    ];
  }
  let inflight = null;
  function refreshGoldRate(force) {
    const g = state();
    if (!force && g.fetched_at && Date.now() - g.fetched_at < STALE_MS) return Promise.resolve(false);
    if (!force && g.tried_at && Date.now() - g.tried_at < 10 * 60 * 1000) return Promise.resolve(false);
    if (inflight) return inflight;
    inflight = (async () => {
      for (const url of priceUrls()) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 8000);
          const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
          clearTimeout(timer);
          if (!res.ok) continue;
          const j = await res.json();
          const perGram = Number(j && j.xau && j.xau.inr) / OZ_GRAMS;
          if (!(perGram > 1000 && perGram < 200000)) continue;
          g.intl24 = Math.round(perGram * 100) / 100;
          g.price_date = String(j.date || "");
          g.fetched_at = Date.now();
          g.error = "";
          return true;
        } catch (e) { /* try the next address */ }
      }
      g.error = "offline";
      g.tried_at = Date.now();
      return false;
    })();
    return inflight.finally(() => { inflight = null; });
  }

  function setManual(rate) { const g = state(); g.manual24 = Math.round(Number(rate)); g.manual_at = Date.now(); }
  function useLive() { const g = state(); delete g.manual24; delete g.manual_at; }

  // After any rate change: re-value, sync Future rows, save, redraw whatever is on screen
  function afterRateChange() {
    applyGoldRate();
    try { syncInvestmentBalancesFromHoldings(false); } catch (e) { console.warn(e); }
    saveAll();
    if (document.body.classList.contains("simple-mode")) { if (window.VaultSimple && window.VaultSimple.refresh) window.VaultSimple.refresh(); }
    else { try { renderAll(); } catch (e) { console.warn(e); } }
  }

  /* ---------- Gold card on the Investments tab ---------- */
  const rs = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  const grams = (n) => (+Number(n).toFixed(3)).toLocaleString("en-IN") + " g";
  function stamp(ms) {
    if (!ms) return "";
    return new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  }
  function rateLine(s) {
    if (s.manual) return `Using <b>your rate</b> ${rs(s.rate24)}/g for 24K (set ${escapeHtml(stamp(s.manualAt))}).`;
    if (s.intl24) return `International gold price for ${escapeHtml(s.priceDate || "today")} is ${rs(s.intl24)}/g; plus ${escapeHtml(String(s.duty))}% India import duty = <b>${rs(s.rate24)}/g</b> for 24K. Checked ${escapeHtml(stamp(s.fetchedAt))}.`;
    return "Couldn't get today's gold price (no internet?). Gold values stay as typed until a rate is available. You can type your jeweller's rate below.";
  }
  function renderGoldCard() {
    const card = document.getElementById("gold-card");
    if (!card) return;
    const s = summary();
    const MK = window.VaultMarkets, etf = MK && MK.metalFundsHtml ? MK.metalFundsHtml("Gold") : { tile: "", note: "", count: 0 };
    if (!s.rows.length && !etf.count) { card.hidden = true; card.innerHTML = ""; return; }
    card.hidden = false;
    if (!s.rows.length) {          // only gold ETFs or funds (GOLDBEES, a gold FoF): no grams or rate to show
      card.innerHTML = `
      <div class="card-head"><h3>Gold</h3><span class="card-sub">Gold ETFs and funds, valued at their daily NAV</span></div>
      <div class="summary-row">${etf.tile}</div>${etf.note}`;
      MK.wireMetalFunds(card);
      return;
    }
    const settingsOpen = !!(card.querySelector(".gold-settings") || {}).open;   // stays open while you change the price
    card.innerHTML = `
      <div class="card-head"><h3>Gold</h3><span class="card-sub">Grams are read from each gold holding's notes, e.g. “50 g 22K” or “12 units” for SGB</span></div>
      <div class="summary-row">
        <div class="summary"><span class="label">Total gold</span><span class="value">${s.grams ? grams(s.grams) : "—"}</span></div>
        <div class="summary"><span class="label">Worth today</span><span class="value">${escapeHtml(fmtINR(s.value))}</span></div>
        ${etf.tile}
        <div class="summary"><span class="label">Rate per gram · 24K / 22K</span><span class="value">${s.rate24 ? rs(s.rate24) + " / " + rs(s.rate22) : "—"}</span></div>
      </div>
      ${etf.note}
      ${s.rows.some(r => !r.grams) ? `<p class="muted small gold-missing">${(() => { const m = s.rows.filter(r => !r.grams); return `${m.map(r => escapeHtml(r.h.entity || "A gold holding")).join(", ")} ${m.length === 1 ? "has" : "have"} no grams in ${m.length === 1 ? "its" : "their"} notes, so ${m.length === 1 ? "its value is" : "their values are"} as typed. Add e.g. “50 g 22K” to the notes to value ${m.length === 1 ? "it" : "them"} by weight.`; })()}</p>` : ""}
      <p class="muted small gold-line">${rateLine(s)}</p>
      <details class="gold-settings">
        <summary>Gold price settings</summary>
      <div class="gold-controls">
        <button type="button" class="btn ghost" id="gold-refresh">↻ Get today's price</button>
        <label class="gold-field">Import duty %<input type="number" id="gold-duty" min="0" max="50" step="0.5" value="${escapeHtml(String(s.duty))}"></label>
        <label class="gold-field">Your jeweller's 24K rate (₹/g)<input type="number" id="gold-manual" min="1000" step="1" placeholder="e.g. 12500" value="${s.manual ? s.rate24 : ""}"></label>
        <button type="button" class="btn ghost" id="gold-use-manual">Use my rate</button>
        ${s.manual ? '<button type="button" class="btn ghost" id="gold-use-live">Use online price</button>' : ""}
      </div>
      </details>`;
    if (settingsOpen) card.querySelector(".gold-settings").open = true;
    if (etf.count) MK.wireMetalFunds(card);
    card.querySelector("#gold-refresh").onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = "Getting today's price…";
      const ok = await refreshGoldRate(true);
      if (typeof toast === "function") toast(ok ? "Gold price updated" : "Couldn't reach the gold price service", ok ? "ok" : "warn");
      afterRateChange();
    };
    card.querySelector("#gold-duty").onchange = (e) => {
      const v = Number(e.target.value);
      if (!(v >= 0 && v <= 50)) return;
      state().duty_pct = v;
      afterRateChange();
    };
    card.querySelector("#gold-use-manual").onclick = () => {
      const v = Number(card.querySelector("#gold-manual").value);
      if (!(v >= 1000 && v <= 200000)) { if (typeof toast === "function") toast("Enter the 24K rate per gram, e.g. 12500", "warn"); return; }
      setManual(v);
      afterRateChange();
    };
    const live = card.querySelector("#gold-use-live");
    if (live) live.onclick = () => { useLive(); refreshGoldRate(false).finally(afterRateChange); };
  }

  window.applyGoldRate = applyGoldRate;
  window.renderGoldCard = renderGoldCard;
  window.VaultGold = { isGoldHolding, parseGold, gramsIn, rate24, rateFor, summary, refresh: refreshGoldRate, setManual, useLive, afterRateChange, state, WEIGHT_RE };

  // Value gold and check today's price. With sign-in (js/cloud.js) this runs once your data has loaded.
  function start() {
    if (typeof appData === "undefined") return;
    if (applyGoldRate()) { try { syncInvestmentBalancesFromHoldings(false); } catch (e) { /* ignore */ } saveAll(); }
    refreshGoldRate(false).then((updated) => { if (updated) afterRateChange(); });
  }
  window.VaultGold.start = start;
  document.addEventListener("DOMContentLoaded", () => { if (!window.VaultCloud) start(); });
})();
