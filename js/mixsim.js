/* Vault — investment mix simulator (Future tab).
   Split your monthly investing across your categories and see when you'd reach FI, or let Vault search for the
   best split: the earliest FI year with at least an 85% chance of never running short (random markets), and at
   least 3 years of expenses in stable money when you stop. It can also suggest moving new money into stable
   options as your FI year gets close. Uses the same year-by-year engine as the FI card; nothing is saved until
   you press "Use this mix", which writes "from this year on" amounts (with Undo). */
(function () {
  "use strict";
  const TARGET = 85;          // chance of never running short, %
  const STABLE_YEARS = 3;     // years of expenses in stable money when you stop
  const M = { token: 0, runToken: 0, running: false, results: null, liveTimer: null, mcTimer: null, live: null };
  const $m = (sel) => document.querySelector(sel);
  const esc = (s) => escapeHtml(String(s == null ? "" : s));
  const yr0 = () => new Date().getFullYear();
  const sid = (s) => String(s.id);
  const pct = (v) => Math.round(Number(v) || 0) + "%";
  const sleep0 = () => new Promise((r) => setTimeout(r, 0));

  /* ---------------- settings ---------------- */
  const settings = () => Object.assign({}, (appData.assumptions || {}).mix_sim || {});
  function saveSettings(patch) {
    appData.assumptions = Object.assign({}, appData.assumptions, { mix_sim: Object.assign({}, settings(), patch) });
    saveAll();
  }
  // Categories the simulator can move money between: money you can use and retirement, not savings accounts or property
  function candidates() {
    return (appData.projection_segments || []).filter((s) => s.type === "investment").filter((s) => {
      const role = segRole(s);
      return (role === "liquid" || role === "retirement" || role === "locked") && !SAVINGS_SEG_PATTERN.test(s.name || "");
    });
  }
  function fromYear() {
    const y = Number(settings().from_year);
    if (y >= yr0() && y <= yr0() + 10) return y;
    return new Date().getMonth() >= 9 ? yr0() + 1 : yr0();      // from October, plan from next January
  }
  const lastYear = () => Math.min(lastWorkYear(), yr0() + Math.max(1, Number((appData.assumptions || {}).years) || 40) - 1);
  // Shown by default: a category your plan puts money into, one a split you used set (even to ₹0), or bonds
  function defaultInclude(s, y) {
    if (effectiveAnnual(s) > 0) return true;
    for (let k = 0; k < 10; k++) if (contribAtYear(s, y + k) > 0) return true;
    if ((appData.projection_segment_yearly || []).some((r) => String(r.segment_id) === sid(s) && String(r.id).startsWith("mix-"))) return true;
    return /bond/i.test(s.name || "");
  }
  function included() {
    const inc = settings().include || {}, y = fromYear();
    return candidates().filter((s) => { const v = inc[sid(s)]; return v === true || (v !== false && defaultInclude(s, y)); });
  }
  const planMonthly = (segs, y) => segs.reduce((t, s) => t + contribAtYear(s, y), 0) / 12;
  function budget() {
    const v = Number(settings().monthly);
    return v > 0 ? v : Math.round(planMonthly(included(), fromYear()) / 1000) * 1000;
  }
  const stepPct = () => { const v = Number(settings().step_pct); return v >= 0 && v <= 30 ? v : 0; };
  function limitsFor(s) {
    const l = (settings().limits || {})[sid(s)] || {};
    const def = /gold|silver/i.test(s.name || "") ? { min: 0, max: 15 } : /bond/i.test(s.name || "") ? { min: 0, max: 25 } : { min: 0, max: 100 };
    const min = hasValue(l.min) ? Math.max(0, Math.min(100, Number(l.min))) : def.min;
    const max = hasValue(l.max) ? Math.max(min, Math.min(100, Number(l.max))) : Math.max(min, def.max);
    return { min, max };
  }
  const GUARANTEED_RE = /\bfd\b|fixed deposit|fixed income|\bppf\b|\bepf\b|\bvpf\b|scss|\bnsc\b|government|g-?sec|\brbi\b|post office|sovereign|tax[- ]free bond/i;
  function traits(s) {
    const g = (settings().guaranteed || {})[sid(s)];
    const vol = mcVolatilityFor(s), role = segRole(s);
    return {
      vol, ret: returnAtYear(s, fromYear()),
      stable: role === "liquid" && vol <= 0.05,
      locked: role !== "liquid",
      guaranteed: g === true || (g !== false && GUARANTEED_RE.test(s.name || "") && !/\bnps\b/i.test(s.name || ""))
    };
  }

  /* ---------------- a split ("mix") ---------------- */
  function planAlloc(segs, B, y) {
    const plan = segs.map((s) => contribAtYear(s, y) / 12), tot = plan.reduce((t, v) => t + v, 0);
    const a = {};
    let used = 0;
    segs.forEach((s, i) => { const v = Math.round((tot > 0 ? B * plan[i] / tot : B / segs.length) / 1000) * 1000; a[sid(s)] = v; used += v; });
    if (segs.length) { const big = segs.reduce((b, s) => (a[sid(s)] > a[sid(b)] ? s : b), segs[0]); a[sid(big)] = Math.max(0, a[sid(big)] + B - used); }
    return a;
  }
  function currentMix() {
    const st = settings(), segs = included(), B = budget(), y = fromYear();
    const saved = st.alloc || {};
    const ok = segs.length && segs.every((s) => hasValue(saved[sid(s)])) && Math.abs(segs.reduce((t, s) => t + Number(saved[sid(s)] || 0), 0) - B) < 2;
    const alloc = ok ? Object.fromEntries(segs.map((s) => [sid(s), Number(saved[sid(s)])])) : planAlloc(segs, B, y);
    const shift = st.shift && st.shift.on && Number(st.shift.year) > y ? { year: Number(st.shift.year) } : null;
    return { segs, alloc, from: y, step: stepPct(), B, shift };
  }
  const risk = (mix) => mix.B > 0 ? mix.segs.reduce((t, s) => t + (mix.alloc[sid(s)] || 0) * traits(s).vol, 0) / mix.B * 100 : 0;
  const shareOf = (mix, test) => mix.B > 0 ? mix.segs.filter((s) => test(traits(s))).reduce((t, s) => t + (mix.alloc[sid(s)] || 0), 0) / mix.B * 100 : 0;
  // From the shift year: new money that went into swinging options (equity, gold) goes to the stable ones instead
  function shiftedAlloc(mix) {
    const risky = mix.segs.filter((s) => !traits(s).stable && !traits(s).locked), safe = mix.segs.filter((s) => traits(s).stable);
    if (!safe.length) return Object.assign({}, mix.alloc);
    const move = risky.reduce((t, s) => t + (mix.alloc[sid(s)] || 0), 0);
    const base = safe.reduce((t, s) => t + (mix.alloc[sid(s)] || 0), 0);
    const out = Object.assign({}, mix.alloc);
    risky.forEach((s) => { out[sid(s)] = 0; });
    safe.forEach((s) => { out[sid(s)] = (mix.alloc[sid(s)] || 0) + (base > 0 ? move * (mix.alloc[sid(s)] || 0) / base : move / safe.length); });
    return out;
  }
  const canShift = (mix) => mix.segs.some((s) => traits(s).stable) && mix.segs.some((s) => !traits(s).stable && !traits(s).locked && (mix.alloc[sid(s)] || 0) > 0);
  // Your year-by-year plan with this split: "from this year on" amounts for each category in the split
  function rulesFor(mix) {
    const ids = mix.segs.map(sid);
    const keep = (appData.projection_segment_yearly || []).filter((r) => !(ids.includes(String(r.segment_id)) && Number(r.year) >= mix.from));
    const add = mix.segs.map((s) => ({ id: "mix-" + sid(s) + "-" + mix.from, segment_id: sid(s), year: mix.from, annual_amount: Math.round((mix.alloc[sid(s)] || 0) * 12),
      return_pct: "", carry: true, growth_pct: mix.step, notes: "Investment mix" }));
    if (mix.shift && mix.shift.year > mix.from) {
      const sh = shiftedAlloc(mix), g = Math.pow(1 + mix.step / 100, mix.shift.year - mix.from);
      mix.segs.forEach((s) => add.push({ id: "mix-" + sid(s) + "-" + mix.shift.year, segment_id: sid(s), year: mix.shift.year, annual_amount: Math.round((sh[sid(s)] || 0) * 12 * g),
        return_pct: "", carry: true, growth_pct: mix.step, notes: "Investment mix: safer from " + mix.shift.year }));
    }
    return keep.concat(add);
  }
  function withMix(mix, fn) {
    const keep = appData.projection_segment_yearly;
    try { appData.projection_segment_yearly = rulesFor(mix); return fn(); } finally { appData.projection_segment_yearly = keep; }
  }
  // Stopping after `stop`: what you'd have, and years of expenses in stable money
  function atStop(stop) {
    const rows = simulatePlan({ payOffLoans: true, stopAfter: stop });
    const r = rows.find((x) => x.year === stop), n = rows.find((x) => x.year === stop + 1);
    return { have: r ? r.usable : null, stableYears: r && n && n.expense > 0 ? r.stable / n.expense : null, short: rows.some((x) => x.unpaid > 0) };
  }
  // The FI year with expected returns: the first year you could stop and never run short
  function evalMix(mix) {
    return withMix(mix, () => {
      const stop = earliestStopYear();
      const usable = {};
      simulatePlan({ payOffLoans: true }).forEach((r) => { usable[r.year] = r.usable; });
      return Object.assign({ stop, usable }, stop != null ? atStop(stop) : { have: null, stableYears: null });
    });
  }
  // Chance (%) of never running short if you stop after `stop`, over n random futures. Runs in small slices.
  function mcSuccess(mix, stop, n, alive) {
    return new Promise((resolve) => {
      let ok = 0, done = 0;
      const slice = () => {
        if (alive && !alive()) { resolve(null); return; }
        const t0 = performance.now();
        withMix(mix, () => {
          while (done < n && performance.now() - t0 < 25) {
            const rows = simulatePlan({ payOffLoans: true, stopAfter: stop, randomReturn: mcRandomReturn() });
            if (!rows.some((r) => r.unpaid > 0)) ok++;
            done++;
          }
        });
        if (done < n) setTimeout(slice, 0); else resolve(ok / n * 100);
      };
      setTimeout(slice, 0);
    });
  }
  // The first year with at least an 85% chance (from the expected-returns FI year on)
  async function safeYear(mix, det, n, alive) {
    if (det.stop == null) return { stop: null, success: null, tried: [] };
    const tried = [];
    for (let w = det.stop; w <= Math.min(det.stop + 6, lastYear()); w++) {
      const s = await mcSuccess(mix, w, n, alive);
      if (s == null) return null;
      tried.push({ stop: w, success: s });
      if (s >= TARGET) return { stop: w, success: s, tried };
    }
    return { stop: null, success: tried.length ? Math.max(...tried.map((t) => t.success)) : null, tried };
  }

  /* ---------------- search ---------------- */
  // Every split in steps of `step`% that keeps each category within its limits
  function splits(segs, step) {
    const U = Math.round(100 / step);
    const lo = segs.map((s) => Math.ceil(limitsFor(s).min / step - 1e-9)), hi = segs.map((s) => Math.floor(limitsFor(s).max / step + 1e-9));
    const out = [], cur = new Array(segs.length).fill(0);
    const rec = (i, left) => {
      if (i === segs.length - 1) { if (left >= lo[i] && left <= hi[i]) { cur[i] = left; out.push(cur.slice()); } return; }
      for (let u = lo[i]; u <= Math.min(hi[i], left); u++) { cur[i] = u; rec(i + 1, left - u); }
    };
    if (segs.length) rec(0, U);
    return out;
  }
  function chooseStep(segs) {
    for (const st of [5, 10, 20, 25]) { if (splits(segs, st).length <= 1200) return st; }
    return 25;
  }
  async function findBest() {
    if (M.running) return;
    const base = currentMix();
    if (!base.segs.length || !(base.B > 0)) { toast("Add a monthly amount and at least one category first."); return; }
    const token = ++M.runToken, alive = () => token === M.runToken;
    M.running = true; M.results = null;
    const step = chooseStep(base.segs), grid = splits(base.segs, step);
    progress(0, grid.length, "Trying " + grid.length.toLocaleString("en-IN") + " splits");
    const tried = [];
    let t0 = performance.now();
    for (let i = 0; i < grid.length; i++) {
      if (token !== M.runToken) return;
      const alloc = Object.fromEntries(base.segs.map((s, k) => [sid(s), base.B * grid[i][k] * step / 100]));
      const mix = { segs: base.segs, alloc, from: base.from, step: base.step, B: base.B, shift: null };
      const det = evalMix(mix);
      tried.push({ mix, det, risk: risk(mix) });
      if (performance.now() - t0 > 30) { progress(i + 1, grid.length, "Trying " + grid.length.toLocaleString("en-IN") + " splits"); await sleep0(); t0 = performance.now(); }
    }
    const reach = tried.filter((x) => x.det.stop != null);
    if (!reach.length) { M.running = false; M.results = { none: true, tried }; progress(null); renderResults(); return; }
    // Check the most promising ones with random markets
    const byFast = reach.slice().sort((a, b) => a.det.stop - b.det.stop || b.det.have - a.det.have || a.risk - b.risk);
    const bestStop = byFast[0].det.stop;
    const steady = reach.filter((x) => x.det.stop <= bestStop + 1).sort((a, b) => a.risk - b.risk).slice(0, 5);
    const pool = [];
    byFast.slice(0, 12).concat(steady).forEach((x) => { if (!pool.includes(x)) pool.push(x); });
    for (let i = 0; i < pool.length; i++) {
      if (token !== M.runToken) return;
      progress(i, pool.length, "Checking the best " + pool.length + " with random markets");
      const sy = await safeYear(pool[i].mix, pool[i].det, 200, alive);
      if (sy == null) return;
      pool[i].safe = sy;
      pool[i].stableSafe = sy.stop != null ? withMix(pool[i].mix, () => atStop(sy.stop).stableYears) : null;
    }
    const okStable = (x) => x.stableSafe == null || x.stableSafe >= STABLE_YEARS;
    const safeOnes = pool.filter((x) => x.safe && x.safe.stop != null);
    const rank = (a, b) => (okStable(b) - okStable(a)) || a.safe.stop - b.safe.stop || b.safe.success - a.safe.success || a.risk - b.risk;
    let best = safeOnes.slice().sort(rank)[0] || null;
    const reached = !!best;
    if (!best) best = pool.slice().sort((a, b) => (b.safe ? b.safe.success : 0) - (a.safe ? a.safe.success : 0) || a.risk - b.risk)[0];
    // A steadier figure for the winner
    progress(0, 1, "Double-checking the best split");
    // Reached: its first ≥85% year. Not reached: the year it did best.
    const bestTried = best.safe && best.safe.tried && best.safe.tried.length ? best.safe.tried.slice().sort((a, b) => b.success - a.success)[0] : null;
    const bestStopYear = reached ? best.safe.stop : (bestTried ? bestTried.stop : best.det.stop);
    best.bestYear = bestStopYear;
    best.success = await mcSuccess(best.mix, bestStopYear, 600, alive);
    if (best.success == null) return;
    const fastest = byFast[0];
    if (fastest !== best) fastest.success = fastest.safe && fastest.safe.tried.length ? fastest.safe.tried[0].success : await mcSuccess(fastest.mix, fastest.det.stop, 300, alive);
    const steadiest = reached ? safeOnes.filter((x) => x.safe.stop <= best.safe.stop && x !== best).sort((a, b) => a.risk - b.risk)[0] : null;
    const steadyPick = steadiest && steadiest.risk < best.risk - 0.5 ? steadiest : null;
    if (steadyPick) steadyPick.success = steadyPick.safe.success;
    // When to move new money into stable options
    let shift = null;
    if (reached && canShift(best.mix)) {
      const stop = best.safe.stop, years = [stop - 2, stop - 1, stop].filter((y) => y > best.mix.from);
      if (years.length) {
        progress(0, years.length + 1, "Testing when to move new money to stable options");
        const baseS = await mcSuccess(best.mix, stop, 600, alive);
        if (baseS == null) return;
        const tries = [];
        for (let i = 0; i < years.length; i++) {
          progress(i + 1, years.length + 1, "Testing when to move new money to stable options");
          const m2 = Object.assign({}, best.mix, { shift: { year: years[i] } });
          if (withMix(m2, () => atStop(stop).short)) continue;          // must still work with expected returns
          const s = await mcSuccess(m2, stop, 600, alive);
          if (s == null) return;
          tries.push({ year: years[i], success: s, stableYears: withMix(m2, () => atStop(stop).stableYears) });
        }
        const top = tries.sort((a, b) => b.success - a.success)[0];
        shift = { base: baseS, stableBase: best.stableSafe, best: top && top.success >= baseS + 2 ? top : null, tries };
      }
    }
    M.running = false;
    M.results = { reached, best, fastest: fastest !== best ? fastest : null, steady: steadyPick, shift, tried: reach, step };
    progress(null);
    renderResults();
  }
  function progress(i, n, label) {
    const el = $m("#mix-progress");
    if (!el) return;
    if (i == null) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.innerHTML = `<div class="mix-progress-bar"><i style="width:${n ? Math.round(i / n * 100) : 0}%"></i></div>
      <span>${esc(label)}${n > 1 ? ` · ${i.toLocaleString("en-IN")} of ${n.toLocaleString("en-IN")}` : ""}…</span>
      <button type="button" class="btn ghost btn-sm" data-mix-stop>Stop</button>`;
    el.querySelector("[data-mix-stop]").onclick = () => { M.runToken++; M.running = false; progress(null); toast("Stopped."); };
  }

  /* ---------------- drawing ---------------- */
  function colorOf(s, i) { return typeof fiRoadColor === "function" ? fiRoadColor(s.name || "", i) : COLORS[i % COLORS.length]; }
  function barHtml(mix) {
    return `<div class="mix-bar">${mix.segs.map((s, i) => { const v = mix.alloc[sid(s)] || 0; return v > 0 ? `<i style="width:${v / mix.B * 100}%;background:${colorOf(s, i)}" title="${esc(s.name)}: ${esc(fmtINR(v))} a month"></i>` : ""; }).join("")}</div>`;
  }
  function allocList(mix, shifted) {
    const a = shifted || mix.alloc;
    return `<ul class="mix-alloc">${mix.segs.map((s, i) => { const v = a[sid(s)] || 0; return `<li><i style="background:${colorOf(s, i)}"></i>${esc(s.name)} <b>${esc(fmtINR(v))}</b> <span>${pct(v / mix.B * 100)}</span></li>`; }).join("")}</ul>`;
  }
  function render(fi) {
    const card = $m("#mix-card");
    if (!card) return;
    M.fi = fi;
    const segs = candidates();
    if (!segs.length) { card.hidden = true; return; }
    card.hidden = false;
    const mix = currentMix(), y = mix.from, planB = planMonthly(mix.segs, y);
    const total = mix.segs.reduce((t, s) => t + (mix.alloc[sid(s)] || 0), 0);
    card.innerHTML = `
      <div class="card-head"><div><h3>Investment mix simulator</h3>
        <span class="card-sub">Split your monthly investing across your categories and see when you'd reach FI, or let Vault find the best split. Nothing changes in your plan until you press “Use this mix”.</span></div></div>
      <div class="mix-budget">
        <label class="field">Monthly investing (₹) <input type="number" id="mix-monthly" min="0" step="1000" value="${Math.round(mix.B)}"></label>
        <label class="field">From January of <input type="number" id="mix-from" min="${yr0()}" max="${yr0() + 10}" value="${y}"></label>
        <label class="field">Yearly step-up (%) <input type="number" id="mix-step" min="0" max="30" step="1" value="${mix.step}"></label>
        <div class="mix-plan-note">Your plan puts ${esc(fmtINR(planB))} a month into these in ${y}.${Math.abs(planB - mix.B) > 1 ? ` <button type="button" class="btn ghost btn-sm" data-mix-plan-budget>Use that</button>` : ""}</div>
      </div>
      <div class="summary-row mix-results" id="mix-results"></div>
      <div class="mix-sliders">${mix.segs.map((s, i) => sliderRow(s, i, mix)).join("") || `<p class="muted">Tick at least one category under “Categories and limits”.</p>`}</div>
      <div class="mix-total" id="mix-total">${totalText(total, mix.B)}</div>
      <label class="fi-inline mix-shift-toggle"${canShift(mix) ? "" : " hidden"}><input type="checkbox" id="mix-shift-on"${mix.shift ? " checked" : ""}> From
        <input type="number" id="mix-shift-year" min="${y + 1}" max="${y + 20}" value="${mix.shift ? mix.shift.year : (M.fi && M.fi.stopAfter ? Math.max(y + 1, M.fi.stopAfter - 1) : y + 2)}">
        put new money for equity and gold into the stable options instead</label>
      <div class="mix-actions">
        <button type="button" class="btn primary" id="mix-find">Find the best mix</button>
        <button type="button" class="btn" id="mix-use">Use this mix</button>
        <button type="button" class="btn ghost" id="mix-reset">Back to my plan's split</button>
      </div>
      <div class="mix-progress" id="mix-progress" hidden></div>
      <div class="mix-change" id="mix-change" role="status"></div>
      <div class="mix-best" id="mix-best"></div>
      <details class="mix-settings" id="mix-settings"${M.settingsOpen ? " open" : ""}><summary>Categories and limits</summary>${settingsHtml()}</details>
      <p class="muted small">FI year: the first year you could stop working and never run short, with each category's expected return. Chance: out of random futures where markets swing (each category by its Monte Carlo swing, moving partly together), how many never run short if you stop then. The best mix is the earliest FI year with at least ${TARGET}% chance and at least ${STABLE_YEARS} years of expenses in stable money (low-swing money you can use, like FD and bonds) when you stop. It's a comparison using your assumptions, not advice.</p>`;
    wire(card);
    renderChange();
    renderResults();
    liveEval(true);
  }
  function sliderRow(s, i, mix) {
    const t = traits(s), l = limitsFor(s), v = mix.alloc[sid(s)] || 0;
    const tags = [`swing ${Math.round(t.vol * 100)}%`, `${+(t.ret * 100).toFixed(2)}% a year`];
    return `<div class="mix-row" data-id="${esc(sid(s))}">
      <div class="mix-name"><i class="mix-dot" style="background:${colorOf(s, i)}"></i><b>${esc(s.name)}</b>
        <span class="mix-tags">${tags.map((x) => `<em>${esc(x)}</em>`).join("")}${t.stable ? "<em class=\"st\">stable</em>" : ""}${t.guaranteed ? "<em class=\"g\">guaranteed</em>" : ""}${t.locked ? "<em class=\"l\">locked till 60</em>" : ""}${l.min > 0 || l.max < 100 ? `<em>${l.min > 0 ? "min " + l.min + "% " : ""}${l.max < 100 ? "max " + l.max + "%" : ""}</em>` : ""}</span></div>
      <input type="range" min="0" max="${Math.round(mix.B)}" step="500" value="${Math.round(v)}" data-mix-slider="${esc(sid(s))}" aria-label="${esc(s.name)} a month">
      <input type="number" class="mix-amt" min="0" step="1000" value="${Math.round(v)}" data-mix-amt="${esc(sid(s))}" aria-label="${esc(s.name)} amount">
      <span class="mix-pct" data-mix-pct="${esc(sid(s))}">${mix.B > 0 ? pct(v / mix.B * 100) : "—"}</span>
    </div>`;
  }
  const totalText = (total, B) => Math.abs(total - B) < 2 ? `Total ${esc(fmtINR(total))} a month ✓` : `Total ${esc(fmtINR(total))} of ${esc(fmtINR(B))}`;
  function settingsHtml() {
    const inc = included().map(sid);
    return `<div class="table-scroll mix-limits-wrap"><table class="data-table mix-limits"><thead><tr><th>Use</th><th>Category</th><th>Min %</th><th>Max %</th><th>Guaranteed</th><th>Swing</th><th>Return</th></tr></thead><tbody>
      ${candidates().map((s) => { const l = limitsFor(s), t = traits(s); return `<tr>
        <td><input type="checkbox" data-mix-inc="${esc(sid(s))}"${inc.includes(sid(s)) ? " checked" : ""}></td><td>${esc(s.name)}</td>
        <td><input type="number" min="0" max="100" step="5" value="${l.min}" data-mix-min="${esc(sid(s))}"></td>
        <td><input type="number" min="0" max="100" step="5" value="${l.max}" data-mix-max="${esc(sid(s))}"></td>
        <td><input type="checkbox" data-mix-g="${esc(sid(s))}"${t.guaranteed ? " checked" : ""}></td>
        <td>${Math.round(t.vol * 100)}%</td><td>${+(t.ret * 100).toFixed(2)}%</td></tr>`; }).join("")}</tbody></table></div>
      <p class="muted small">Swing is how much a category's return moves from year to year in the Monte Carlo; stable means a swing of 5% or less and money you can use before 60. Returns come from the Investments tab (Investment categories in Settings). Gold starts capped at 15% and bonds at 25% of new money; change any limit here. The part of PF taken from your salary can't be changed, so set it as Retirement's minimum.</p>`;
  }
  function mixFromInputs() {
    const base = currentMix(), alloc = {};
    base.segs.forEach((s) => { const el = $m(`[data-mix-amt="${sid(s)}"]`); alloc[sid(s)] = el ? Math.max(0, Number(el.value) || 0) : (base.alloc[sid(s)] || 0); });
    return Object.assign({}, base, { alloc });
  }
  // Move one category; the others make room in proportion, within their limits, so the total stays the same
  function rebalance(mix, id, v) {
    const B = mix.B, lim = (s) => { const l = limitsFor(s); return { lo: B * l.min / 100, hi: B * l.max / 100 }; };
    const me = mix.segs.find((s) => sid(s) === id);
    const out = Object.assign({}, mix.alloc);
    const lm = lim(me);
    out[id] = Math.max(lm.lo, Math.min(lm.hi, v));
    const others = mix.segs.filter((s) => sid(s) !== id);
    for (let pass = 0; pass < 4; pass++) {
      const gap = B - mix.segs.reduce((t, s) => t + out[sid(s)], 0);
      if (Math.abs(gap) < 1) break;
      const room = others.map((s) => { const l = lim(s); return gap > 0 ? l.hi - out[sid(s)] : out[sid(s)] - l.lo; });
      const tot = room.reduce((t, r) => t + Math.max(0, r), 0);
      if (tot <= 0) { out[id] += gap; break; }
      others.forEach((s, k) => { out[sid(s)] += Math.sign(gap) * Math.min(Math.max(0, room[k]), Math.abs(gap) * Math.max(0, room[k]) / tot); });
    }
    Object.keys(out).forEach((k) => { out[k] = Math.max(0, Math.round(out[k])); });
    const diff = B - mix.segs.reduce((t, s) => t + out[sid(s)], 0);
    if (diff) { const big = mix.segs.reduce((b, s) => (out[sid(s)] > out[sid(b)] ? s : b), mix.segs[0]); out[sid(big)] = Math.max(0, out[sid(big)] + diff); }
    return Object.assign({}, mix, { alloc: out });
  }
  function showAlloc(mix) {
    mix.segs.forEach((s) => {
      const v = mix.alloc[sid(s)] || 0;
      const sl = $m(`[data-mix-slider="${sid(s)}"]`), am = $m(`[data-mix-amt="${sid(s)}"]`), pc = $m(`[data-mix-pct="${sid(s)}"]`);
      if (sl && document.activeElement !== sl) sl.value = Math.round(v);
      if (am && document.activeElement !== am) am.value = Math.round(v);
      if (pc) pc.textContent = mix.B > 0 ? pct(v / mix.B * 100) : "—";
    });
    const tot = $m("#mix-total");
    if (tot) tot.innerHTML = totalText(mix.segs.reduce((t, s) => t + (mix.alloc[sid(s)] || 0), 0), mix.B);
  }
  function wire(card) {
    const num = (sel, key, f) => { const el = card.querySelector(sel); if (el) el.addEventListener("change", () => { const v = f(Number(el.value)); if (v != null) { M.results = null; saveSettings({ [key]: v, alloc: null }); render(M.fi); } }); };
    num("#mix-monthly", "monthly", (v) => (v >= 0 ? Math.round(v) : null));
    num("#mix-from", "from_year", (v) => (v >= yr0() && v <= yr0() + 10 ? v : null));
    num("#mix-step", "step_pct", (v) => (v >= 0 && v <= 30 ? v : null));
    const pb = card.querySelector("[data-mix-plan-budget]");
    if (pb) pb.addEventListener("click", () => { M.results = null; saveSettings({ monthly: null, alloc: null }); render(M.fi); });
    card.querySelectorAll("[data-mix-slider]").forEach((el) => {
      el.addEventListener("input", () => { const m = rebalance(mixFromInputs(), el.dataset.mixSlider, Number(el.value)); M.pending = m; showAlloc(m); liveEval(false, m); });
      el.addEventListener("change", () => { if (M.pending) saveSettings({ alloc: M.pending.alloc }); });
    });
    card.querySelectorAll("[data-mix-amt]").forEach((el) => {
      el.addEventListener("change", () => { const m = rebalance(mixFromInputs(), el.dataset.mixAmt, Number(el.value)); showAlloc(m); saveSettings({ alloc: m.alloc }); liveEval(false, m); });
    });
    const sOn = card.querySelector("#mix-shift-on"), sYr = card.querySelector("#mix-shift-year");
    const saveShift = () => { saveSettings({ shift: { on: !!(sOn && sOn.checked), year: Number(sYr && sYr.value) || null } }); liveEval(false); };
    if (sOn) sOn.addEventListener("change", saveShift);
    if (sYr) sYr.addEventListener("change", saveShift);
    card.querySelector("#mix-find").addEventListener("click", findBest);
    card.querySelector("#mix-reset").addEventListener("click", () => { M.results = null; saveSettings({ alloc: null, shift: null }); render(M.fi); });
    card.querySelector("#mix-use").addEventListener("click", () => useMix(currentMix()));
    const det = card.querySelector("#mix-settings");
    det.addEventListener("toggle", () => { M.settingsOpen = det.open; });
    const map = (attr, key, val) => card.querySelectorAll(`[${attr}]`).forEach((el) => el.addEventListener("change", () => {
      const id = el.getAttribute(attr), st = settings(), obj = Object.assign({}, st[key] || {});
      obj[id] = val(el, obj[id]);
      M.results = null;
      saveSettings({ [key]: obj, alloc: null });
      render(M.fi);
    }));
    map("data-mix-inc", "include", (el) => el.checked);
    map("data-mix-g", "guaranteed", (el) => el.checked);
    map("data-mix-min", "limits", (el, cur) => Object.assign({}, cur || {}, { min: Number(el.value) || 0 }));
    map("data-mix-max", "limits", (el, cur) => Object.assign({}, cur || {}, { max: el.value === "" ? 100 : Number(el.value) }));
  }
  // The results strip for the split in the sliders: expected FI year now, the chance a moment later
  function liveEval(immediate, mixArg) {
    clearTimeout(M.liveTimer); clearTimeout(M.mcTimer);
    const run = () => {
      const mix = mixArg || currentMix();
      if (!mix.segs.length) { const el = $m("#mix-results"); if (el) el.innerHTML = ""; return; }
      const det = evalMix(mix);
      M.live = { mix, det, safe: null };
      drawLive();
      const token = ++M.token, alive = () => token === M.token;
      M.mcTimer = setTimeout(async () => {
        const sy = await safeYear(mix, det, 300, alive);
        if (sy == null || !alive()) return;
        M.live.safe = sy;
        M.live.stableSafe = sy.stop != null ? withMix(mix, () => atStop(sy.stop).stableYears) : null;
        drawLive();
      }, 350);
    };
    if (immediate) run(); else M.liveTimer = setTimeout(run, 120);
  }
  function drawLive() {
    const el = $m("#mix-results");
    if (!el || !M.live) return;
    const { mix, det, safe } = M.live, fi = M.fi;
    const age = (y) => (y != null && ageIn(y) != null ? " · age " + ageIn(y) : "");
    const planStop = fi && fi.stopAfter != null ? fi.stopAfter : null;
    const cmp = det.stop == null ? "" : planStop == null ? "Your plan: not yet" : det.stop < planStop ? `${planStop - det.stop} yr sooner than your plan (${planStop + 1})` : det.stop > planStop ? `${det.stop - planStop} yr later than your plan (${planStop + 1})` : `Same as your plan`;
    const stable = safe && safe.stop != null ? M.live.stableSafe : det.stableYears;
    el.innerHTML = `
      <div class="summary"><span class="label">FI year (expected returns)</span><span class="value">${det.stop != null ? det.stop + 1 : "Not yet"}</span><span class="meta">${det.stop != null ? esc(cmp + age(det.stop + 1)) : "This split doesn't get you there"}</span></div>
      <div class="summary"><span class="label">With ≥${TARGET}% chance</span><span class="value">${safe ? (safe.stop != null ? safe.stop + 1 : "Not yet") : "…"}</span><span class="meta">${safe ? (safe.stop != null ? `${Math.round(safe.success)}% chance if you stop after ${safe.stop}` : safe.success != null && safe.tried.length ? `At best ${Math.round(safe.success)}% (stopping after ${safe.tried.slice().sort((a, b) => b.success - a.success)[0].stop})` : "") : "Checking random markets"}</span></div>
      <div class="summary"><span class="label">Stable money when you stop</span><span class="value">${stable != null ? (+stable.toFixed(1)) + " yrs" : "—"}</span><span class="meta">${stable != null ? (stable >= STABLE_YEARS ? "of expenses ✓" : `of expenses (aim for ${STABLE_YEARS})`) : ""}</span></div>
      <div class="summary"><span class="label">New money</span><span class="value">${pct(shareOf(mix, (t) => t.guaranteed))} guaranteed</span><span class="meta">${pct(shareOf(mix, (t) => t.locked))} locked till 60 · swing ${(+risk(mix).toFixed(1))}%</span></div>`;
  }
  function renderResults() {
    const el = $m("#mix-best");
    if (!el) return;
    const R = M.results;
    if (!R) { el.innerHTML = ""; return; }
    if (R.none) { el.innerHTML = `<div class="fi-plan fi-plan-warn">None of the splits reaches FI before ${lastYear() + 1} with this monthly amount. Try a bigger amount, a step-up, or the FI card's suggestions.</div>`; return; }
    const pickHtml = (x, label, cls, why) => {
      const stop = cls === "fastest" ? x.det.stop : x.safe && x.safe.stop != null ? x.safe.stop : (x.bestYear != null ? x.bestYear : x.det.stop);
      const stable = x === R.best ? x.stableSafe : x.det.stableYears;
      return `<div class="mix-pick ${cls}">
        <div class="mix-pick-head"><span class="mix-badge">${esc(label)}</span><b>FI ${stop + 1}</b><span>${x.success != null ? Math.round(x.success) + "% chance" : ""}${stable != null ? ` · ${+stable.toFixed(1)} yrs stable` : ""} · swing ${(+x.risk.toFixed(1))}%</span></div>
        <div class="muted small">${esc(why)}</div>
        ${barHtml(x.mix)}${allocList(x.mix)}
        <button type="button" class="btn btn-sm" data-mix-try="${cls}">Try it in the sliders</button></div>`;
    };
    const b = R.best;
    const head = R.reached
      ? `<b>Best for you:</b> FI from ${b.safe.stop + 1}${ageIn(b.safe.stop + 1) != null ? ` (age ${ageIn(b.safe.stop + 1)})` : ""}, with a ${Math.round(b.success)}% chance of never running short if you stop after ${b.safe.stop}.`
      : `<b>No split reaches a ${TARGET}% chance</b> with ${esc(fmtINR(R.best.mix.B))} a month, even working until ${lastYear()}. The one with the best chance stops after ${b.bestYear}: ${Math.round(b.success)}%. A bigger monthly amount, a step-up or the FI card's suggestions would help more than the split.`;
    let shiftHtml = "";
    if (R.shift && R.shift.best) {
      const s = R.shift.best, sh = shiftedAlloc(b.mix);
      shiftHtml = `<div class="mix-shift-tip"><b>Also:</b> from ${s.year}, put the new money for ${esc(b.mix.segs.filter((x) => !traits(x).stable && !traits(x).locked).map((x) => x.name).join(" and "))} into ${esc(b.mix.segs.filter((x) => traits(x).stable).map((x) => x.name).join(" and "))} instead.
        Chance ${Math.round(R.shift.base)}% → <b>${Math.round(s.success)}%</b>, FI year stays ${b.safe.stop + 1}${s.stableYears != null ? `, stable money when you stop ${R.shift.stableBase != null ? (+R.shift.stableBase.toFixed(1)) + " → " : ""}${+s.stableYears.toFixed(1)} yrs` : ""}.
        ${allocList(b.mix, sh)}<button type="button" class="btn btn-sm" data-mix-try="best-shift">Try it with the shift</button></div>`;
    } else if (R.shift) {
      shiftHtml = `<div class="mix-shift-tip muted">Moving new money into stable options in the last years before FI doesn't raise the chance here (${R.shift.tries.map((t) => `from ${t.year}: ${Math.round(t.success)}%`).join(", ")}, against ${Math.round(R.shift.base)}% without), so the best split stays as it is.</div>`;
    }
    el.innerHTML = `
      <div class="fi-plan">${head}</div>
      <div class="mix-picks">
        ${pickHtml(b, "Best for you", "best", R.reached ? `Earliest FI with at least ${TARGET}% chance and ${STABLE_YEARS} years of expenses in stable money.` : "The best chance found.")}
        ${R.fastest ? pickHtml(R.fastest, "Fastest", "fastest", "Earliest FI with expected returns, but a lower chance if markets swing.") : ""}
        ${R.steady ? pickHtml(R.steady, "Steadiest", "steady", "Swings least while still reaching FI as early as the best mix.") : ""}
      </div>
      ${shiftHtml}
      <div class="chart-wrap mix-chart"><canvas id="chart-mix-frontier" role="img" aria-label="Splits tried: swing against FI year"></canvas></div>
      <p class="muted small">Each dot is a split Vault tried (${R.tried.length.toLocaleString("en-IN")} that reach FI, in ${R.step}% steps), coloured by its FI year: further left swings less, higher has more money with expected returns. Swinging more usually means more money on average but a wider range of outcomes, which is what the chance measures. The big dots are the picks above.</p>`;
    el.querySelectorAll("[data-mix-try]").forEach((btn) => btn.addEventListener("click", () => {
      const k = btn.dataset.mixTry, x = k === "fastest" ? R.fastest : k === "steady" ? R.steady : R.best;
      const shift = k === "best-shift" && R.shift && R.shift.best ? { on: true, year: R.shift.best.year } : { on: false, year: null };
      saveSettings({ alloc: x.mix.alloc, shift });
      render(M.fi);
      toast("Loaded into the sliders. Press “Use this mix” to put it in your plan.");
    }));
    drawChart(R);
  }
  function drawChart(R) {
    if (!$m("#chart-mix-frontier") || typeof makeChart !== "function") return;
    const tc = themeColors();
    const at = R.best.safe && R.best.safe.stop != null ? R.best.safe.stop : (R.best.bestYear != null ? R.best.bestYear : R.best.det.stop);
    R.chartYear = at;
    const pt = (x) => ({ x: +x.risk.toFixed(2), y: Math.round(x.det.usable[at] || 0), fi: x.det.stop + 1 });
    const years = Array.from(new Set(R.tried.map((x) => x.det.stop + 1))).sort((a, b) => a - b);
    const shades = ["#8b5cf6", "#06b6d4", "#fb923c", "#f43f5e", "#84cc16", "#94a3b8"];
    const pick = (x, label, color) => (x ? [{ label, data: [pt(x)], backgroundColor: color, borderColor: "#ffffff", borderWidth: 2, pointRadius: 8, pointHoverRadius: 9, order: 0 }] : []);
    makeChart("chart-mix-frontier", "scatter", {
      datasets: pick(R.best, "Best for you", "#10d9a3").concat(pick(R.fastest, "Fastest", "#fbbf24"), pick(R.steady, "Steadiest", "#38bdf8"),
        years.map((y, i) => ({ label: "FI " + y, data: R.tried.filter((x) => x.det.stop + 1 === y).map(pt), backgroundColor: shades[i % shades.length] + "55", pointRadius: 3.5, pointHoverRadius: 5, order: 1 })))
    }, {
      plugins: {
        legend: { display: true, position: "top", labels: { color: tc.text, usePointStyle: true, pointStyle: "circle", boxWidth: 8, font: { size: 11, family: "Inter" } } },
        tooltip: { backgroundColor: tc.tooltipBg, borderColor: tc.tooltipBorder, borderWidth: 1, titleColor: tc.text, bodyColor: tc.text, padding: 10,
          callbacks: { label: (c) => ` ${c.dataset.label}: ${fmtINR(c.raw.y)} at the end of ${at} · FI ${c.raw.fi} · swing ${c.raw.x}%` } }
      },
      scales: {
        x: { title: { display: true, text: "Swing of new money (%) · further left is steadier", color: tc.textDim, font: { size: 10, family: "Inter" } }, ticks: { color: tc.textDim, font: { size: 10 } }, grid: { color: tc.grid } },
        y: { title: { display: true, text: "Money you can use at the end of " + at + " (expected)", color: tc.textDim, font: { size: 10, family: "Inter" } },
          ticks: { color: tc.textDim, font: { size: 10 }, callback: (v) => fmtINR(v), maxTicksLimit: 6 }, grid: { color: tc.grid } }
      }
    });
  }

  /* ---------------- use it, and undo ---------------- */
  function useMix(mix) {
    const total = mix.segs.reduce((t, s) => t + (mix.alloc[sid(s)] || 0), 0);
    if (!mix.segs.length || Math.abs(total - mix.B) > 2) { toast("The split doesn't add up to your monthly amount yet."); return; }
    const ids = mix.segs.map(sid);
    const before = (appData.projection_segment_yearly || []).filter((r) => ids.includes(String(r.segment_id)) && Number(r.year) >= mix.from).map((r) => Object.assign({}, r));
    const next = rulesFor(mix);
    const added = next.filter((r) => String(r.id).startsWith("mix-") && ids.includes(String(r.segment_id)) && Number(r.year) >= mix.from).map((r) => String(r.id));
    appData.projection_segment_yearly = next;
    const inc = Object.assign({}, settings().include || {});
    mix.segs.forEach((s) => { inc[sid(s)] = true; });            // keep these in the simulator, even at ₹0
    appData.assumptions = Object.assign({}, appData.assumptions, { mix_sim: Object.assign({}, settings(), { include: inc }) });
    const label = `${fmtINR(mix.B)} a month from ${mix.from}${mix.step ? `, +${mix.step}% a year` : ""}${mix.shift ? `, safer from ${mix.shift.year}` : ""}`;
    appData.assumptions = Object.assign({}, appData.assumptions, { mix_last: { on: new Date().toISOString().slice(0, 10), before, added, label } });
    saveAll();
    renderAll();
    toast(`Your plan now puts ${label} into ${mix.segs.map((s) => s.name).join(", ")}. Undo it on the simulator if you like.`);
  }
  function renderChange() {
    const el = $m("#mix-change");
    if (!el) return;
    const c = (appData.assumptions || {}).mix_last;
    const rows = appData.projection_segment_yearly || [];
    if (!c || !Array.isArray(c.added) || !c.added.every((id) => rows.some((r) => String(r.id) === id))) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.innerHTML = `<span><b>In your plan since ${esc(c.on)}:</b> ${esc(c.label)}. You'll see it as “from this year on” amounts on the Investments tab.</span>
      <span class="fi-change-actions"><button type="button" class="btn btn-sm" data-mix-undo>Undo</button><button type="button" class="btn btn-sm ghost" data-mix-keep>Keep it</button></span>`;
    const clear = (undo) => {
      if (undo) appData.projection_segment_yearly = (appData.projection_segment_yearly || []).filter((r) => !c.added.includes(String(r.id))).concat(c.before || []);
      const next = Object.assign({}, appData.assumptions);
      delete next.mix_last;
      appData.assumptions = next;
      saveAll();
      renderAll();
      if (undo) toast("Undone: your plan's amounts are back as they were.");
    };
    el.querySelector("[data-mix-undo]").addEventListener("click", () => clear(true));
    el.querySelector("[data-mix-keep]").addEventListener("click", () => clear(false));
  }

  window.VaultMix = { render, findBest, currentMix, evalMix, rulesFor, withMix, splits, rebalance, shiftedAlloc, traits, limitsFor, mcSuccess, safeYear, state: M };
})();
