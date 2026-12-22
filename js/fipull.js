/* Vault — After FI: how to pull your money (Future tab).
   Once you stop working, your plan pays each year's expenses from income that keeps coming (rent, pension),
   then sells investments in the order set in FI details ("Spend first"). This card shows, year by year, how much
   that is from each category, the tax on those sales, and the steps to follow. It uses the same engine and the
   same stop year as the FI card, so its numbers match. You can preview the other two orders without saving;
   "Use this order" saves it to your plan. */
(function () {
  "use strict";
  const ORDERS = [
    { key: "proportional", name: "A bit of everything",
      how: "sell a little from every category, in proportion to what's in each. Your mix stays the same as you spend, so you rebalance as you go." },
    { key: "fd_first", name: "FD & savings first",
      how: "use FD and savings first; when they run out, gold and other assets; equity last, so it has the longest to grow." },
    { key: "equity_first", name: "Equity first",
      how: "sell equity first, then gold and other assets, and keep FD and savings for last." },
    { key: "tax_smart", name: "Tax-smart",
      how: "sell each person's tax-free equity gains first (₹1.25 lakh each a year), then FD and savings, then gold (smallest gains first), and other equity last: the least tax for the same money." },
    { key: "buckets", name: "Buckets",
      how: "keep a few years of spending in savings (Cash) and more in FD or bonds (Steady). Spend from Cash; Steady tops it up every year; equity and gold top Steady up only after a good year, so you never sell in a fall." }
  ];
  const S = { preview: null, perMonth: false, real: false, all: false, mc: null, mcRunning: false };
  // "Chance in good and bad years": each order run in many random futures (the same random returns as Monte Carlo)
  const sig = () => { const t = JSON.stringify([appData.projection_segments, appData.investments, appData.assumptions, appData.family_goals, appData.policies, appData.loans, appData.real_estate]); let h = 5381; for (let i = 0; i < t.length; i += 7) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return t.length + ":" + h; };
  function runChances(fi, stop) {
    if (S.mcRunning) return;
    const key = sig() + "|" + stop, res = {}, n = 150, todo = ORDERS.map((o) => o.key);
    S.mcRunning = true; S.mc = { key, res, done: 0, n };
    const step = () => {
      const o = todo.shift();
      if (!o) { S.mcRunning = false; render(fi); return; }
      res[o] = withPlanChanges({ assumptions: { withdraw_order: o } }, () => {
        let ok = 0;
        for (let k = 0; k < n; k++) { const opts = { payOffLoans: true, randomReturn: mcRandomReturn() }; if (stop != null) opts.stopAfter = stop; if (!simulatePlan(opts).some((r) => r.unpaid > 0)) ok++; }
        return Math.round(ok / n * 100);
      });
      S.mc.done++; render(fi); setTimeout(step, 30);
    };
    render(fi); setTimeout(step, 30);
  }
  const $p = (sel) => document.querySelector(sel);
  const esc = (s) => escapeHtml(String(s == null ? "" : s));
  const savedOrder = () => taxSettings().order;
  const orderOf = (k) => ORDERS.find((o) => o.key === k) || ORDERS[0];
  const ageTxt = (y) => (ageIn(y) == null ? "" : `age ${ageIn(y)}`);
  const pctOf = (a, t) => (t > 0 ? Math.round(a / t * 100) : 0);

  // Your plan with one withdrawal order, stopping work after the FI card's year (or when your plan says, if no FI year)
  function runOrder(order, stop) {
    return withPlanChanges({ assumptions: { withdraw_order: order } }, () => {
      const opts = { payOffLoans: true, trackDraws: true };
      if (stop != null) opts.stopAfter = stop;
      const rows = simulatePlan(opts);
      const last = stop != null ? stop : lastWorkYear();
      const post = rows.filter((r) => r.year > last && r.year > rows[0].year);
      const short = post.find((r) => r.unpaid > 0) || null;
      const end = rows[rows.length - 1];
      const d = deflator();
      return { order, rows, post, last, short, end, fiStop: earliestStopYear(),
        tax: post.reduce((t, r) => t + (r.tax || 0), 0), taxToday: post.reduce((t, r) => t + (r.tax || 0) / d(r.year), 0),
        stableAtStop: (rows.find((r) => r.year === last) || {}).stable || 0 };
    });
  }
  // Divide by this to see an amount in today's money
  const deflator = () => { const i = taxSettings().inflation, y0 = new Date().getFullYear(); return (y) => Math.pow(1 + i, Math.max(0, y - y0)); };
  // The earliest FI year wins; then the money that lasts longest; then the most left; then the least tax
  function bestOf(list) {
    const score = (x) => [x.fiStop == null ? 1e9 : x.fiStop, x.short ? -x.short.year : -1e9, -x.end.usable, x.tax];
    return list.slice().sort((a, b) => { const A = score(a), B = score(b); for (let i = 0; i < A.length; i++) if (Math.abs(A[i] - B[i]) > (i >= 2 ? 1000 : 0)) return A[i] - B[i]; return 0; })[0];
  }
  // Categories in the order of how much is pulled from them over the years
  function categoriesOf(post) {
    const tot = new Map();
    post.forEach((r) => (r.draws || []).forEach((d) => tot.set(d.name, (tot.get(d.name) || 0) + d.amount)));
    return [...tot.entries()].sort((a, b) => b[1] - a[1]).map(([name], i) => ({ name, color: /property/i.test(name) ? "#84cc16" : /savings/i.test(name) ? "#38bdf8" : fiRoadColor(name, i) }));
  }
  const pulled = (r) => (r.draws || []).reduce((t, d) => t + d.amount, 0);
  const salesTax = (r) => (r.draws || []).reduce((t, d) => t + d.tax, 0);
  const byName = (r, name) => (r.draws || []).filter((d) => d.name === name).reduce((t, d) => t + d.amount, 0);
  const incomeUsed = (r) => Math.max(0, Math.min(r.income, r.expense + (r.incomeTax || 0)));

  function render(fi) {
    const card = $p("#pull-card");
    if (!card) return;
    const hasPlan = fi && (appData.projection_segments || []).some((s) => s.type === "expense" && effectiveAnnual(s) > 0);
    if (!hasPlan) { card.hidden = true; return; }
    const stop = fi.stopAfter != null ? fi.stopAfter : null;
    const mine = savedOrder();
    if (S.preview === mine) S.preview = null;
    const list = ORDERS.map((o) => runOrder(o.key, stop));
    const best = bestOf(list);
    const cur = list.find((x) => x.order === (S.preview || mine)) || list[0];
    const k = S.perMonth ? 12 : 1, per = (S.perMonth ? "a month" : "a year") + (S.real ? ", in today's money" : "");
    const d = deflator(), dv = (y) => (S.real ? d(y) : 1);
    const M = (v, y) => fmtINR((v || 0) / k / dv(y));
    card.hidden = false;
    if (!cur.post.length) {
      card.innerHTML = `<div class="card-head"><h3>After FI: how to pull your money</h3></div>
        <p class="muted">Your plan has you working through its last year (${cur.last}), so there's nothing to pull yet. Set when work income ends on the Future tab's Income rows, or make the plan longer in Settings.</p>`;
      return;
    }
    const first = cur.post[0], fy = first.year;
    const cats = categoriesOf(cur.post);
    const startTxt = stop != null ? `you reach FI and stop working after ${stop}` : `your work income ends after ${cur.last} (you don't reach FI earlier in this plan)`;
    // ---- first year
    const p1 = pulled(first), t1 = salesTax(first);
    const segs = appData.projection_segments || [];
    const incNames = segs.filter((s) => s.type === "income" && !isWorkIncome(s) && contribAtYear(s, fy) > 0).map((s) => s.name);
    const incWhat = incNames.concat(first.pension > 0.5 ? ["pension"] : []).join(", ");
    const chips = cats.filter((c) => byName(first, c.name) > 0.5).map((c) => {
      const a = byName(first, c.name);
      return `<div class="pull-chip"><span class="pull-dot" style="background:${c.color}"></span><span class="pull-chip-name">${esc(c.name)}</span><b>${M(a, fy)}</b><span class="muted">${pctOf(a, p1)}%</span></div>`;
    }).join("");
    const firstBox = `
      <div class="pull-first">
        <div class="pull-first-title">Your first year ${stop != null ? "after FI" : "after work income ends"}: <b>${fy}</b>${ageIn(fy) != null ? ` <span class="muted">(${ageTxt(fy)})</span>` : ""}</div>
        <div class="pull-figs">
          <div class="pull-fig"><span class="muted">You spend</span><b>${M(first.expense, fy)}</b></div>
          <div class="pull-fig"><span class="muted">Income still coming</span>${first.income > 0.5 ? `<b>${M(first.income, fy)}</b>${incWhat ? `<span class="muted small">${esc(incWhat)}</span>` : ""}` : `<b>None</b><span class="muted small">no rent or pension yet</span>`}</div>
          <div class="pull-fig pull-fig-main"><span class="muted">You pull from investments</span><b>${M(p1, fy)}</b><span class="muted small">${S.perMonth ? `${fmtINR(p1 / dv(fy))} a year` : `${fmtINR(p1 / 12 / dv(fy))} a month`}</span>${first.fromGoals > 0.5 ? `<span class="muted small">+ ${M(first.fromGoals, fy)} from money set aside</span>` : ""}</div>
          <div class="pull-fig"><span class="muted">Tax on what you sell</span><b>${M(t1, fy)}</b>${first.incomeTax > 1 ? `<span class="muted small">+ ${M(first.incomeTax, fy)} on interest, pension</span>` : ""}</div>
        </div>
        ${S.real ? `<p class="muted small pull-real">In today's money. In ${fy} you'd actually pull ${fmtINR(p1 / k)} ${S.perMonth ? "a month" : "a year"}.</p>` : ""}
        ${p1 > 0.5 ? `<div class="pull-chips">${chips}</div>` : `<p class="muted small">Income covers that year: nothing to sell.</p>`}
        ${first.unpaid > 0 ? `<p class="pull-warn">Your money falls short by ${M(first.unpaid, fy)} this year.</p>` : ""}
      </div>`;
    // ---- steps
    const steps = [];
    if (first.income > 0.5) steps.push(`<b>Use income that keeps coming first</b>${incNames.length ? ` (${esc(incNames.join(", "))}${first.pension > 0.5 ? ", pension" : ""})` : ""}: ${fmtINR(first.income)} in ${fy}.`);
    steps.push(`<b>Then sell from your investments.</b> Your ${S.preview ? "previewed" : "plan's"} order, <i>${esc(orderOf(cur.order).name)}</i>: ${esc(orderOf(cur.order).how)}`);
    steps.push(`<b>Once a year</b> (say each April), sell that year's amount (${fmtINR(p1)} in ${fy}) and move it to your savings account. Pay yourself <b>${fmtINR(p1 / 12)} a month</b> from there. A monthly withdrawal plan (SWP) from your funds does the same job.`);
    const yrsStable = p1 > 0 ? cur.stableAtStop / p1 : 0;
    if (cur.stableAtStop > 0.5 && cur.order !== "buckets") steps.push(`<b>Keep 2–3 years of pulls in steady money</b> (FD, savings, bonds). You'd have ${fmtINR(cur.stableAtStop)} there when you stop: about ${yrsStable >= 10 ? Math.round(yrsStable) : (+yrsStable.toFixed(1))} year${Math.abs(yrsStable - 1) < 0.05 ? "" : "s"} of pulls. In a bad market year take that year's money from it instead of selling equity low, and top it up from equity in a good year.`);
    cur.post.forEach((r) => (r.events || []).filter((e, i, all) => e.type !== "rebalance" || all.findIndex((x) => x.type === "rebalance") === i).forEach((e) => {
      if (e.type === "rebalance") e = Object.assign({}, e, { amount: (r.events || []).filter((x) => x.type === "rebalance").reduce((t, x) => t + x.amount, 0) });
      const when = `In <b>${r.year}</b>${ageIn(r.year) != null ? ` (${ageTxt(r.year)})` : ""}`;
      if (e.type === "unlock") steps.push(`${when} <b>PF/NPS unlocks</b> (${fmtINR(e.total)}): ${e.toPension > 0.5 ? `${fmtINR(e.toPension)} buys a pension (about ${fmtINR(e.toPension * e.pensionRate)} a year) and ` : ""}${fmtINR(e.lump)} moves to ${esc(e.to)}, which you then spend from like the rest.`);
      else if (e.type === "rebalance") steps.push(`${when} your <b>${esc(e.from)} moves to ${esc(e.to)}</b> (${fmtINR(e.amount)} after tax), as set in FI details, so pulls come from there after that.`);
      else if (e.type === "locked") steps.push(`${when} <b>${esc(e.name)} unlocks</b>: ${fmtINR(e.amount)} moves to ${esc(e.to)}.`);
      else if (e.type === "mature") steps.push(`${when} <b>${esc(e.name)} matures</b>: ${fmtINR(e.amount)}, ${/^kept for/.test(e.to) ? esc(e.to) : `moves to ${esc(e.to)}`}.`);
    }));
    // goals paid from money set aside: one line per goal
    const paid = {};
    cur.post.forEach((r) => (r.events || []).filter((e) => e.type === "goal").forEach((e) => { const k = e.name + "|" + e.from; if (!paid[k]) paid[k] = { name: e.name, from: e.from, first: r.year, amount: 0 }; paid[k].amount += e.amount; }));
    Object.values(paid).forEach((g) => steps.push(`From <b>${g.first}</b>, <b>${esc(g.name)}</b> is paid first from ${esc(g.from)}, the money you set aside for it (${fmtINR(g.amount)} in all), so it isn't taken from the rest.`));
    if (cur.order === "buckets") {
      const BK = taxSettings().buckets, need1 = Math.max(0, first.expense - first.income - (first.fromGoals || 0));
      const atStop = (cur.rows.find((r) => r.year === cur.last) || first).usable, half = 0.5 * atStop;
      const cashAmt = Math.min(half, BK.cash * need1), steadyAmt = Math.max(0, Math.min(half - cashAmt, BK.steady * need1)), capped = BK.cash * need1 + BK.steady * need1 > half + 1;
      const refills = cur.post.filter((r) => (r.events || []).some((e) => e.type === "refill")), bad = cur.post.filter((r) => (r.events || []).some((e) => e.type === "badyear"));
      steps.push(`<b>Your buckets in ${fy}:</b> about ${fmtINR(cashAmt)} in savings (Cash${capped ? "" : `, ${BK.cash} years`}) and ${fmtINR(steadyAmt)} in FD or bonds (Steady${capped ? "" : `, ${BK.steady} years`}); the rest stays in equity and gold.${capped ? ` That's less than ${BK.cash} + ${BK.steady} years of spending, because Cash and Steady never take more than half your money (${fmtINR(atStop)} when you stop).` : " Cash and Steady never take more than half your money."}`);
      steps.push(`<b>Every year:</b> top Cash back up from Steady. If equity had a good year (not down, and not more than ${BK.drop}% below its best), sell enough equity or gold, tax-smart, to fill Steady again${refills.length ? ` (${refills.length} of your ${cur.post.length} years in this plan, starting ${refills[0].year})` : ""}. In a bad year, sell nothing from equity: Steady carries you${bad.length ? ` (${bad.length} such years here)` : ""}.`);
    }
    const harv = cur.post.flatMap((r) => (r.events || []).filter((e) => e.type === "harvest").map((e) => Object.assign({ year: r.year }, e)));
    if (harv.length) {
      const y1 = harv[0].year, inY1 = harv.filter((e) => e.year === y1);
      steps.push(`<b>Before every 31 March:</b> book tax-free gains: sell and buy back equity with up to ₹1.25 lakh of gains per person (${inY1.map((e) => `${esc(e.owner)} ${fmtINR(e.amount)}`).join(", ")} in ${y1}). It costs nothing in tax and lowers the tax when you really sell.`);
    }
    if (taxSettings().on && taxSettings().byOwner) steps.push(`<b>Each person is taxed separately</b> (FI details): sell from the owner who still has tax-free gains left this year, and keep interest in the names of people with little other income.`);
    if (taxSettings().on) steps.push(`<b>Tax:</b> equity gains up to ₹1.25 lakh a year are tax-free, so sell equity in different years rather than all at once. Other gains (gold, property, business) pay 12.5% + cess, and FD interest and pension pay slab rates (nothing up to ₹12 lakh of income). After FI you'd pay about ${fmtINR(cur.tax)} in tax in all.`);
    const lastsTxt = cur.short ? `<span class="text-danger">runs short in ${cur.short.year}${ageIn(cur.short.year) != null ? ` (${ageTxt(cur.short.year)})` : ""}</span>` : `<span class="text-success">lasts to ${cur.end.year}</span>, with ${fmtINR(cur.end.usable)} you can use left`;
    // ---- compare the three orders
    const mcOk = S.mc && S.mc.key === sig() + "|" + stop ? S.mc : null;
    const safest = mcOk && !S.mcRunning ? ORDERS.map((o) => o.key).sort((a, b) => (mcOk.res[b] || 0) - (mcOk.res[a] || 0))[0] : null;
    const cmpCards = list.map((x) => {
      const isMine = x.order === mine, isBest = x === best, isCur = x === cur;
      const p = pulled(x.post[0] || {});
      const split = categoriesOf(x.post.slice(0, 1)).map((c) => `${esc(c.name)} ${pctOf(byName(x.post[0], c.name), p)}%`).join(" · ");
      const left = S.real ? x.end.usable / d(x.end.year) : x.end.usable, tax = S.real ? x.taxToday : x.tax;
      return `<button type="button" class="pull-opt${isCur ? " pull-opt-cur" : ""}" data-pull-show="${x.order}" aria-pressed="${isCur}">
        <span class="pull-opt-top"><b>${esc(orderOf(x.order).name)}</b>${isMine ? `<span class="pull-tag">your plan</span>` : ""}${isBest ? `<span class="pull-tag pull-best">best for you</span>` : ""}${safest === x.order ? `<span class="pull-tag pull-safe">safest in bad years</span>` : ""}<span class="pull-opt-show muted small">${isCur ? "showing" : "show"}</span></span>
        <span class="pull-opt-figs">
          <span><small>FI year</small><b>${x.fiStop != null ? x.fiStop + 1 : "—"}</b></span>
          <span><small>Money lasts</small><b>${x.short ? `<span class="text-danger">short in ${x.short.year}</span>` : `<span class="text-success">to ${x.end.year}</span>`}</b></span>
          <span><small>Left to use at end</small><b>${fmtINR(left)}</b></span>
          <span><small>Tax after FI</small><b>${fmtINR(tax)}</b></span>
          ${mcOk && mcOk.res[x.order] != null ? `<span><small>Chance, good &amp; bad years</small><b class="${mcOk.res[x.order] >= 85 ? "text-success" : mcOk.res[x.order] < 50 ? "text-danger" : ""}">${mcOk.res[x.order]}%</b></span>` : ""}
        </span>
        <span class="muted small pull-split">${fy}: ${split || "nothing sold"}</span>
      </button>`;
    }).join("");
    const bestNote = best.order === mine ? `Your plan's order is already the best of these for you.`
      : `<b>${esc(orderOf(best.order).name)}</b> works better for you than your plan's order${best.fiStop != null && (list.find((x) => x.order === mine).fiStop == null || best.fiStop < list.find((x) => x.order === mine).fiStop) ? `: FI in ${best.fiStop + 1}` : ""}.`;
    // ---- table
    const shown = S.all ? cur.post : cur.post.slice(0, 10);
    const evTxt = (r) => (r.events || []).map((e) => (e.type === "unlock" ? "PF/NPS unlocks" : e.type === "rebalance" ? `${e.from} → ${e.to}` : e.type === "mature" ? `${e.name} matures` : e.type === "goal" ? `${e.name} from ${e.from}` : e.type === "freed" ? `${e.from} paid: rest of ${e.name} free to use` : e.type === "refill" ? `equity → Steady ${fmtINR(e.amount)}` : e.type === "tocash" ? `Steady → Cash ${fmtINR(e.amount)}` : e.type === "badyear" ? "bad year: no equity sold" : e.type === "glide" ? `filling Steady ${fmtINR(e.amount)}` : e.type === "harvest" ? `${e.owner}: book ${fmtINR(e.amount)} gains` : `${e.name} unlocks`)).join(" · ");
    const head = `<tr><th>Year</th><th class="num">You spend</th><th class="num">Income</th><th class="num">Pull</th>${cats.map((c) => `<th class="num"><span class="pull-dot" style="background:${c.color}"></span>${esc(c.name)}</th>`).join("")}<th class="num">Tax</th><th class="num">Money left</th></tr>`;
    const body = shown.map((r) => `<tr class="${r.unpaid > 0 ? "pull-short" : ""}">
        <td><b>${r.year}</b>${ageIn(r.year) != null ? ` <span class="muted small">${ageIn(r.year)}</span>` : ""}${evTxt(r) ? `<span class="pull-ev">${esc(evTxt(r))}</span>` : ""}${r.unpaid > 0 ? `<span class="pull-ev text-danger">short ${M(r.unpaid, r.year)}</span>` : ""}</td>
        <td class="num">${M(r.expense, r.year)}</td>
        <td class="num">${r.income > 0.5 ? M(r.income, r.year) : `<span class="muted">—</span>`}</td>
        <td class="num"><b>${pulled(r) > 0.5 ? M(pulled(r), r.year) : "—"}</b></td>
        ${cats.map((c) => { const a = byName(r, c.name); return `<td class="num">${a > 0.5 ? M(a, r.year) : `<span class="muted">—</span>`}</td>`; }).join("")}
        <td class="num">${r.tax > 0.5 ? M(r.tax, r.year) : `<span class="muted">—</span>`}</td>
        <td class="num">${fmtINR(r.usable / dv(r.year))}</td>
      </tr>`).join("");
    card.innerHTML = `
      <div class="card-head pull-head">
        <div><h3>After FI: how to pull your money</h3>
          <p class="muted small pull-sub">From ${fy}, when ${startTxt}. Same plan and numbers as the FI card above. Your money ${lastsTxt}.</p></div>
        <div class="pull-tools">
          <div class="seg-toggle" role="group" aria-label="Order">${ORDERS.map((o) => `<button type="button" class="${o.key === cur.order ? "active" : ""}" data-pull-order="${o.key}" aria-pressed="${o.key === cur.order}">${esc(o.name)}</button>`).join("")}</div>
          <div class="seg-toggle" role="group" aria-label="Amounts"><button type="button" class="${S.perMonth ? "" : "active"}" data-pull-per="year">A year</button><button type="button" class="${S.perMonth ? "active" : ""}" data-pull-per="month">A month</button></div>
          <div class="seg-toggle" role="group" aria-label="Money"><button type="button" class="${S.real ? "" : "active"}" data-pull-real="0" title="What you'd actually pull that year">Actual ₹</button><button type="button" class="${S.real ? "active" : ""}" data-pull-real="1" title="Taking out inflation: what it's worth today">Today's ₹</button></div>
        </div>
      </div>
      ${S.preview ? `<div class="pull-preview">Previewing <b>${esc(orderOf(S.preview).name)}</b>: not saved. <button class="btn btn-sm" id="pull-use">Use this order in my plan</button> <button class="btn btn-sm ghost" id="pull-back">Back to my plan's order</button></div>` : ""}
      ${firstBox}
      <div class="pull-cols">
        <div class="pull-steps"><h4>How to pull</h4><ol>${steps.map((x) => `<li>${x}</li>`).join("")}</ol></div>
        <div class="pull-compare"><h4>Which order works best for you</h4>
          <div class="pull-opts">${cmpCards}</div>
          <div class="pull-mc">${S.mcRunning ? `<span class="muted small">Checking ${ORDERS.length} orders in ${S.mc.n} random futures each… ${S.mc.done} of ${ORDERS.length} done</span>`
            : `<button class="btn btn-sm" id="pull-mc">${mcOk ? "Check again" : "Check each in good and bad years"}</button><span class="muted small">${mcOk ? `Chance = how many of ${mcOk.n} random futures (markets up and down, like Monte Carlo) never run short.` : "Runs each order in many random futures, the way markets really move, to see which survives bad years best."}</span>`}</div>
          <p class="muted small">${bestNote} Best = the earliest FI year, then money that lasts longest, then the most left${safest ? `; safest = the highest chance in random futures` : ""}. Change it any time in FI details (Spend first).</p>
        </div>
      </div>
      <h4 class="pull-h">Year by year: where each year's money comes from <span class="muted small">(${per})</span></h4>
      <div class="pull-chart"><canvas id="chart-pull"></canvas></div>
      <div class="pull-legend">${first.income > 0.5 || cur.post.some((r) => r.income > 0.5) ? `<span><span class="pull-dot" style="background:#64748b"></span>Income &amp; pension</span>` : ""}${cats.map((c) => `<span><span class="pull-dot" style="background:${c.color}"></span>${esc(c.name)}</span>`).join("")}<span><span class="pull-line"></span>You spend</span></div>
      <div class="table-scroll"><table class="data-table pull-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>
      ${cur.post.length > 10 ? `<button class="btn btn-sm ghost pull-all" id="pull-all">${S.all ? "Show the first 10 years" : `Show all ${cur.post.length} years`}</button>` : ""}
      <p class="muted small pull-foot">Pull = what you sell, including the tax on it. Money left = what you can still use at the end of that year.${S.real ? ` Today's ₹ takes out ${+(taxSettings().inflation * 100).toFixed(1)}% inflation a year.` : ""} General information from your own plan, not financial advice.</p>`;
    // chart
    const tc = themeColors();
    const axis = (v) => { const n = Number(v) || 0; if (n >= 1e7) return "₹" + (+(n / 1e7).toFixed(2)) + " Cr"; if (n >= 1e5) return "₹" + (+(n / 1e5).toFixed(1)) + " L"; return n ? "₹" + Math.round(n).toLocaleString("en-IN") : "₹0"; };
    const ds = [{ type: "line", label: "You spend", data: cur.post.map((r) => r.expense / k / dv(r.year)), borderColor: "#f43f5e", backgroundColor: "transparent", borderDash: [6, 4], borderWidth: 2, pointRadius: 0, fill: false, order: 0, tension: 0.25 }];
    if (cur.post.some((r) => r.income > 0.5)) ds.push({ type: "bar", label: "Income & pension", data: cur.post.map((r) => incomeUsed(r) / k / dv(r.year)), backgroundColor: "#64748bcc", stack: "s", order: 1, borderRadius: 3 });
    cats.forEach((c) => ds.push({ type: "bar", label: c.name, data: cur.post.map((r) => byName(r, c.name) / k / dv(r.year)), backgroundColor: c.color + "cc", hoverBackgroundColor: c.color, stack: "s", order: 1, borderRadius: 3 }));
    makeChart("chart-pull", "bar", { labels: cur.post.map((r) => String(r.year)), datasets: ds }, {
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false }, tooltip: {
        backgroundColor: tc.tooltipBg, borderColor: tc.tooltipBorder, borderWidth: 1, titleColor: tc.text, bodyColor: tc.text, footerColor: tc.text, padding: 10, cornerRadius: 8, boxPadding: 5,
        filter: (it) => it.raw > 0.5,
        callbacks: { title: (it) => (it.length ? `${it[0].label}${ageIn(Number(it[0].label)) != null ? ` (age ${ageIn(Number(it[0].label))})` : ""}` : ""),
          label: (c) => ` ${c.dataset.label}: ${fmtINR(c.raw)}`,
          footer: (it) => { const r = it.length ? cur.post[it[0].dataIndex] : null; return r && pulled(r) > 0.5 ? `Pull ${fmtINR(pulled(r) / k / dv(r.year))} · tax ${fmtINR(salesTax(r) / k / dv(r.year))}` : ""; } } } },
      scales: { x: { stacked: true, ticks: { color: tc.textDim, font: { size: 10 }, maxRotation: 0, autoSkip: true }, grid: { display: false } },
        y: { stacked: true, min: 0, ticks: { color: tc.textDim, font: { size: 10 }, callback: axis, maxTicksLimit: 6 }, grid: { color: tc.grid } } }
    });
    // controls
    card.querySelectorAll("[data-pull-order]").forEach((b) => b.addEventListener("click", () => { const o = b.dataset.pullOrder; S.preview = o === mine ? null : o; render(fi); }));
    card.querySelectorAll("[data-pull-show]").forEach((b) => b.addEventListener("click", () => { const o = b.dataset.pullShow; S.preview = o === mine ? null : o; render(fi); }));
    card.querySelectorAll("[data-pull-real]").forEach((b) => b.addEventListener("click", () => { S.real = b.dataset.pullReal === "1"; render(fi); }));
    card.querySelectorAll("[data-pull-per]").forEach((b) => b.addEventListener("click", () => { S.perMonth = b.dataset.pullPer === "month"; render(fi); }));
    const all = card.querySelector("#pull-all"); if (all) all.addEventListener("click", () => { S.all = !S.all; render(fi); });
    const back = card.querySelector("#pull-back"); if (back) back.addEventListener("click", () => { S.preview = null; render(fi); });
    const mcb = card.querySelector("#pull-mc"); if (mcb) mcb.addEventListener("click", () => runChances(fi, stop));
    const use = card.querySelector("#pull-use");
    if (use) use.addEventListener("click", () => {
      // Saved like the FI card's own fixes, so its "Undo" puts the old order back
      const o = S.preview, A = appData.assumptions || {};
      const lbl = (typeof FI_FIX_LABELS !== "undefined" && FI_FIX_LABELS.withdraw_order) || { name: "Spend first, when income falls short", show: (v) => orderOf(v).name };
      const had = Object.prototype.hasOwnProperty.call(A, "withdraw_order");
      const change = { key: "withdraw_order", had, from: had ? A.withdraw_order : null, to: o, name: lbl.name,
        fromText: lbl.show(had ? A.withdraw_order : undefined), toText: lbl.show(o), on: new Date().toISOString().slice(0, 10) };
      S.preview = null;
      appData.assumptions = Object.assign({}, A, { withdraw_order: o, fi_last_change: change });
      saveAll(); renderAll();
      toast(`Your plan now spends “${orderOf(o).name}” first. Undo it on the FI card if you like.`);
    });
  }
  window.VaultPull = { render, _runOrder: runOrder, _bestOf: bestOf };
})();
