/* Vault — Family goals (Goals tab).
   Big family costs your plan pays for: kids' college, weddings and gifts, a car every few years, renovation,
   parents' health costs, or anything else. Each goal is a cost in today's money that rises with its own
   inflation; it happens once, every year for a few years (college), or every N years (car).
   Saved in your account (table "family_goals"). Goals marked "In my plan" become read-only rows in the
   Planned Expenses category you pick, so the FI number, Road to FI and After FI all include them.
   Your older savings goals (table "goals") are unchanged and listed below. */
(function () {
  "use strict";
  const KINDS = {
    college: { label: "Kids' college", infl: 8, cost: 6, re: /kid|educ|school|child|college/i, cat: "Kids & Education", color: "#8b5cf6" },
    wedding: { label: "Wedding / gift", infl: 6, cost: 20, re: /family|household|gift|wedding|event/i, cat: "Family & gifts", color: "#ec4899" },
    car: { label: "Car", infl: 5, cost: 10, re: /transport|vehicle|car|auto/i, cat: "Transport & Vehicle", color: "#06b6d4" },
    renovation: { label: "Renovation", infl: 6, cost: 8, re: /hous|home|renov/i, cat: "Housing", color: "#f59e0b" },
    parents: { label: "Parents' health", infl: 8, cost: 2, re: /health|medic/i, cat: "Health", color: "#10b981" },
    other: { label: "Other", infl: 6, cost: 5, re: null, cat: "Other", color: "#94a3b8" }
  };
  const $g = (s, c = document) => c.querySelector(s);
  const esc = (s) => escapeHtml(String(s == null ? "" : s));
  const y0 = () => new Date().getFullYear();
  const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? 0 : Number(v));
  const has = (v) => v !== "" && v != null && !isNaN(Number(v));
  const yes = (v) => v === true || v === "true" || v === "yes" || v === 1 || v === "1";
  const goals = () => appData.family_goals || (appData.family_goals = []);
  const family = () => appData.family || [];
  const memberOf = (g) => family().find((m) => String(m.id) === String(g.member_id)) || null;
  const nameOfM = (m) => (m ? (m.relation === "self" ? (m.name || "You") : m.name) : "");
  const birthOfM = (m) => (m ? (m.relation === "self" ? num(m.birth_year) || num((appData.assumptions || {}).birth_year) : num(m.birth_year)) : 0);
  const selfBirth = () => birthOfM(family().find((m) => m.relation === "self")) || num((appData.assumptions || {}).birth_year);
  const planEnd = () => y0() + (num((appData.assumptions || {}).years) || 40);
  const kindOf = (g) => KINDS[g.kind] || KINDS.other;
  const R = (v) => (Math.abs(num(v)) < 100000 ? "₹" + Math.round(num(v)).toLocaleString("en-IN") : fmtINR(num(v)));
  const lakhTxt = (l) => (num(l) >= 100 ? `₹${+(num(l) / 100).toFixed(2)} Cr` : `₹${+num(l).toFixed(2)}L`);
  const inflOf = (g) => (has(g.inflation_pct) ? Number(g.inflation_pct) : kindOf(g).infl);

  // When a goal happens: first year, how often (0 = once, 1 = every year, N = every N years), last year
  function schedule(g) {
    const m = memberOf(g), born = birthOfM(m) || num(g.birth_year);
    let first = num(g.first_year), every = num(g.every_years), last = num(g.last_year);
    if (g.kind === "college") { const age = has(g.start_age) ? num(g.start_age) : 18; first = born ? born + age : first; every = 1; last = first + Math.max(1, num(g.years) || 4) - 1; }
    else if (g.kind === "wedding") { const age = has(g.start_age) ? num(g.start_age) : 27; first = born ? born + age : first; every = 0; last = first; }
    else {
      if (!first) first = y0() + 1;
      if (every > 0) {
        if (g.kind === "car" && has(g.last_age) && selfBirth()) last = selfBirth() + num(g.last_age);
        else if (g.kind === "parents" && has(g.last_age) && born) last = born + num(g.last_age);
        if (!last) last = planEnd();
      } else last = first;
    }
    if (last < first) last = first;
    return { first, every, last, born };
  }
  // Each time the goal happens and what it costs then (today's cost, rising with its inflation; less resale for a car)
  function occurrences(g) {
    const s = schedule(g), out = [], i = inflOf(g) / 100, net = num(g.cost_lakh) * 100000 * (1 - (g.kind === "car" ? num(g.resale_pct) / 100 : 0));
    if (!s.first || !(net > 0)) return out;
    const step = s.every > 0 ? s.every : 1;
    for (let y = s.first; y <= s.last && y <= planEnd(); y += step) {
      if (y >= y0()) out.push({ year: y, amount: net * Math.pow(1 + i, y - y0()), today: net });
      if (s.every === 0) break;
    }
    return out;
  }
  function whenText(g) {
    const s = schedule(g), m = memberOf(g);
    if (!s.first) return "—";
    const ages = s.born ? ` (age ${s.first - s.born}${s.last !== s.first ? `–${s.last - s.born}` : ""})` : "";
    if (g.kind === "college") return `${s.first}–${s.last}${ages}`;
    if (s.every === 0) return `${s.first}${ages}`;
    if (s.every === 1) return `Every year, ${s.first}–${s.last}`;
    return `${s.first}, then every ${s.every} years to ${s.last}${g.kind === "parents" && m ? "" : ""}`;
  }
  function defaultName(g) {
    const m = memberOf(g), who = nameOfM(m);
    if (g.kind === "college") return who ? `${who}'s college` : "College";
    if (g.kind === "wedding") return who ? `${who}'s wedding` : "Wedding";
    if (g.kind === "car") return "Car";
    if (g.kind === "renovation") return "Home renovation";
    if (g.kind === "parents") return who ? `${who}'s health costs` : "Parents' health costs";
    return "Goal";
  }
  const nameOf = (g) => String(g.name || "").trim() || defaultName(g);

  /* ---------- your plan's rows ---------- */
  const expCats = () => [...new Set((appData.projection_segments || []).filter((s) => s.type === "expense" && !/^(policies|goals)/.test(String(s.contrib_source || ""))).map((s) => String(s.category || "").trim()).filter(Boolean))];
  function defaultCat(g) {
    const k = kindOf(g), cats = expCats();
    return cats.find((c) => c.toLowerCase() === k.cat.toLowerCase()) || (k.re && cats.find((c) => k.re.test(c))) || k.cat;
  }
  const catOf = (g) => String(g.plan_category || "").trim() || defaultCat(g);
  function detailsOf(g) {
    const s = schedule(g), m = memberOf(g);
    const parts = [kindOf(g).label, `${lakhTxt(g.cost_lakh)}${g.kind === "college" ? " a year" : ""} today`];
    if (m) parts.push(`for ${nameOfM(m)}`);
    parts.push(whenText(g));
    parts.push(`rises ${inflOf(g)}% a year`);
    if (g.kind === "car" && num(g.resale_pct)) parts.push(`less ${num(g.resale_pct)}% for the old car`);
    return parts.filter(Boolean).join(" · ");
  }
  function syncGoalSegments() {
    if (!appData.projection_segments) appData.projection_segments = [];
    const segs = appData.projection_segments, want = [];
    goals().forEach((g) => {
      if (!yes(g.in_plan)) return;
      const occ = occurrences(g);
      if (!occ.length) return;
      const s = schedule(g);
      const first = occ[0];
      want.push({ id: "goal-" + g.id, name: nameOf(g), type: "expense", monthly_amount: 0, annual_amount: Math.round(first.amount),
        yoy_growth_pct: inflOf(g), return_pct: 0, start_year: first.year, end_year: Math.min(s.last, planEnd()), current_balance: 0,
        every_years: s.every, category: catOf(g), contrib_source: "goals", notes: detailsOf(g) });
    });
    const mine = (x) => String(x.contrib_source || "") === "goals";
    const old = segs.filter(mine);
    const same = old.length === want.length && want.every((w) => { const o = old.find((x) => String(x.id) === w.id); return o && Object.keys(w).every((k) => String(o[k]) === String(w[k])); });
    if (same) return false;
    for (let i = segs.length - 1; i >= 0; i--) if (mine(segs[i])) segs.splice(i, 1);
    want.forEach((w) => segs.push(w));
    return true;
  }

  /* ---------- the page ---------- */
  let chart = null;
  function fiWith(segsFilter) {
    const keep = appData.projection_segments;
    try { if (segsFilter) appData.projection_segments = keep.filter(segsFilter); return fiAnalysis(); }
    catch (e) { return null; }
    finally { appData.projection_segments = keep; }
  }
  function render() {
    const root = $g("#family-goals");
    if (!root) return;
    syncGoalSegments();
    const gs = goals();
    const quick = `<div class="goal-quick">${Object.entries(KINDS).map(([k, v]) => `<button class="btn btn-sm ghost" data-goal-add="${k}">+ ${v.label}</button>`).join("")}</div>`;
    if (!gs.length) {
      root.innerHTML = `<div class="card"><div class="card-head"><h3>Family goals</h3></div>
        <p class="muted">Big costs your plan should pay for: kids' college, weddings and gifts, a car every few years, renovation, parents' health. Each one goes into your FI plan in the year it happens, rising with inflation.</p>${quick}</div>`;
      wire(root); return;
    }
    const inPlan = gs.filter((g) => yes(g.in_plan));
    const all = inPlan.flatMap((g) => occurrences(g).map((o) => Object.assign({ g }, o)));
    const next = all.slice().sort((a, b) => a.year - b.year)[0];
    const totalToday = all.reduce((t, o) => t + o.today, 0);
    const withG = fiWith(null), without = inPlan.length ? fiWith((s) => String(s.contrib_source || "") !== "goals") : withG;
    const fiY = (f) => (f && f.stopAfter != null ? f.stopAfter + 1 : null);
    const effect = (() => {
      if (!inPlan.length) return { v: "—", s: "no goals in your plan" };
      const a = fiY(without), b = fiY(withG);
      if (a == null && b == null) return { v: "No FI year", s: "with or without goals" };
      if (b == null) return { v: "No FI year", s: `with goals · FI ${a} without`, cls: "text-danger" };
      if (a === b) return { v: `FI ${b}`, s: "goals don't move it", cls: "text-success" };
      return { v: `FI ${b}`, s: `${b - a} year${b - a === 1 ? "" : "s"} later than without (${a})`, cls: "text-danger" };
    })();
    const tile = (l, v, s, cls) => `<div class="summary"><span class="label">${l}</span><span class="value ${cls || ""}">${v}<span class="summary-sub">${s}</span></span></div>`;
    // college overlapping a monthly line in the same category (e.g. school fees running past 18)
    const warn = [];
    inPlan.filter((g) => g.kind === "college").forEach((g) => {
      const s = schedule(g), cat = catOf(g);
      (appData.projection_segments || []).filter((x) => x.type === "expense" && !/^(policies|goals)/.test(String(x.contrib_source || "")) && String(x.category || "") === cat && effectiveAnnual(x) > 0)
        .forEach((x) => { const e = num(x.end_year) || 9999, st = num(x.start_year) || 0; if (st <= s.last && e >= s.first) warn.push(`“${esc(x.name)}” (${R(effectiveAnnual(x) / 12)} a month until ${esc(x.end_year || "—")}) runs during ${esc(nameOf(g))} (${s.first}–${s.last}). If it's school fees, end it the year before college starts so the two aren't counted together.`); });
    });
    // Money set aside for each goal (Investments → ✎ "Set aside for") and how much of the goal it pays in your plan
    const goalsOfH = (h) => String(h.goal_id == null ? "" : h.goal_id).split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
    const linked = (g) => (appData.investments || []).filter((h) => goalsOfH(h).includes(String(g.id)));
    const paidBy = {};
    if (gs.some((g) => linked(g).length)) {
      try { simulatePlan({ payOffLoans: true, trackDraws: true }).forEach((r) => (r.events || []).forEach((e) => { if (e.type === "goal") paidBy[e.goalId] = (paidBy[e.goalId] || 0) + e.amount; })); } catch (e) { /* shown without it */ }
    }
    const setAsideTxt = (g, occ) => {
      const hs = linked(g);
      if (!hs.length) return "";
      const now = hs.reduce((t, h) => t + num(h.current_value_lakh) * 100000, 0), total = occ.reduce((t, o) => t + o.amount, 0), paid = paidBy[String(g.id)] || 0;
      const after = (h) => { const ids = goalsOfH(h), i = ids.indexOf(String(g.id)); return i > 0 ? ` (what's left after ${ids.slice(0, i).map((id) => { const x = goals().find((y) => String(y.id) === id); return x ? esc(nameOf(x)) : "another goal"; }).join(", ")})` : ""; };
      return `<span class="goal-aside">Set aside: ${hs.map((h) => esc(h.entity) + after(h)).join(", ")} (${fmtINR(now)} now)${yes(g.in_plan) && total ? ` · pays ${fmtINR(paid)} of ${fmtINR(total)} (${Math.round(paid / total * 100)}%)` : ""}</span>`;
    };
    const rows = gs.slice().sort((a, b) => (schedule(a).first || 9999) - (schedule(b).first || 9999)).map((g) => {
      const occ = occurrences(g), m = memberOf(g), k = kindOf(g);
      return `<tr data-goal="${esc(g.id)}">
        <td><span class="goal-dot" style="background:${k.color}"></span><b>${esc(nameOf(g))}</b><span class="fam-sub">${esc(k.label)}${g.notes ? ` · ${esc(g.notes)}` : ""}</span>${setAsideTxt(g, occ)}</td>
        <td>${m ? esc(nameOfM(m)) : `<span class="muted">—</span>`}</td>
        <td>${esc(whenText(g))}</td>
        <td class="num">${lakhTxt(g.cost_lakh)}${g.kind === "college" ? " a year" : ""}<span class="fam-sub">rises ${inflOf(g)}%${g.kind === "car" && num(g.resale_pct) ? ` · less ${num(g.resale_pct)}% resale` : ""}</span></td>
        <td class="num">${occ.length ? `${fmtINR(occ[0].amount)}<span class="fam-sub">in ${occ[0].year}</span>` : `<span class="muted">—</span>`}</td>
        <td class="num">${occ.length ? `${fmtINR(occ.reduce((t, o) => t + o.amount, 0))}<span class="fam-sub">${occ.length} time${occ.length === 1 ? "" : "s"}</span>` : "—"}</td>
        <td>${yes(g.in_plan) ? esc(catOf(g)) : `<span class="muted">not in plan</span>`}</td>
        <td class="actions"><button class="btn-mini" data-goal-edit="${esc(g.id)}" title="Edit">✎</button><button class="btn-mini danger" data-goal-del="${esc(g.id)}" title="Delete">🗑</button></td></tr>`;
    }).join("");
    root.innerHTML = `
      <div class="summary-row goal-tiles">
        ${tile("Goals in your plan", `${inPlan.length}`, `${gs.length - inPlan.length ? `${gs.length - inPlan.length} more not counted` : "all counted"}`)}
        ${tile("Next up", next ? `${next.year}` : "—", next ? `${esc(nameOf(next.g))} · ${fmtINR(next.amount)}` : "nothing coming")}
        ${tile("All goals, today's money", fmtINR(totalToday), "over your plan")}
        ${tile("Your FI year", effect.v, effect.s, effect.cls)}
      </div>
      <div class="card" id="goal-list-card">
        <div class="card-head goal-head-row"><h3>Family goals</h3>${quick}</div>
        ${warn.map((w) => `<p class="fam-flag warn">${w}</p>`).join("")}
        <div class="table-scroll"><table class="data-table fam-table goal-table">
          <thead><tr><th>Goal</th><th>For</th><th>When</th><th class="num">Cost today</th><th class="num">First time</th><th class="num">In all</th><th>In plan, under</th><th></th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        <p class="muted small">Costs are in today's money and rise each year by their own rate; "First time" and "In all" are what you'd actually pay then. To pay a goal from money you've set aside (SSY for college, an FD for a wedding…), open the holding on the Investments tab (✎) and pick the goal under "Set aside for". Goals in your plan show in Planned Expenses under the category shown, and your FI number, Road to FI and After FI include them.</p>
      </div>
      ${all.length ? `<div class="card"><div class="card-head"><h3>Your big costs over the years</h3><span class="muted small">what you'd pay each year</span></div><div class="goal-chart"><canvas id="chart-goals"></canvas></div></div>` : ""}`;
    if (all.length) drawChart(inPlan);
    wire(root);
  }
  function drawChart(list) {
    const years = [...new Set(list.flatMap((g) => occurrences(g).map((o) => o.year)))].sort((a, b) => a - b);
    if (!years.length) return;
    const from = years[0], to = years[years.length - 1], labels = [];
    for (let y = from; y <= to; y++) labels.push(String(y));
    const tc = themeColors();
    const ds = list.map((g) => {
      const occ = new Map(occurrences(g).map((o) => [o.year, o.amount]));
      return { label: nameOf(g), data: labels.map((y) => occ.get(Number(y)) || 0), backgroundColor: kindOf(g).color + "cc", hoverBackgroundColor: kindOf(g).color, stack: "g", borderRadius: 3 };
    }).filter((d) => d.data.some((v) => v > 0));
    const axis = (v) => { const n = Number(v) || 0; if (n >= 1e7) return "₹" + (+(n / 1e7).toFixed(2)) + " Cr"; if (n >= 1e5) return "₹" + (+(n / 1e5).toFixed(1)) + " L"; return n ? "₹" + Math.round(n).toLocaleString("en-IN") : "₹0"; };
    chart = makeChart("chart-goals", "bar", { labels, datasets: ds }, {
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: true, position: "bottom", labels: { color: tc.textDim, boxWidth: 10, boxHeight: 10 } },
        tooltip: { backgroundColor: tc.tooltipBg, borderColor: tc.tooltipBorder, borderWidth: 1, titleColor: tc.text, bodyColor: tc.text, padding: 10, cornerRadius: 8, boxPadding: 5,
          filter: (it) => it.raw > 0, callbacks: { label: (c) => ` ${c.dataset.label}: ${fmtINR(c.raw)}` } } },
      scales: { x: { stacked: true, ticks: { color: tc.textDim, font: { size: 10 }, maxRotation: 0, autoSkip: true }, grid: { display: false } },
        y: { stacked: true, min: 0, ticks: { color: tc.textDim, font: { size: 10 }, callback: axis, maxTicksLimit: 6 }, grid: { color: tc.grid } } }
    });
  }
  function wire(root) {
    root.querySelectorAll("[data-goal-add]").forEach((b) => b.addEventListener("click", () => goalForm(null, { kind: b.dataset.goalAdd })));
    root.querySelectorAll("[data-goal-edit]").forEach((b) => b.addEventListener("click", () => goalForm(b.dataset.goalEdit)));
    root.querySelectorAll("[data-goal-del]").forEach((b) => b.addEventListener("click", () => {
      const g = goals().find((x) => String(x.id) === b.dataset.goalDel);
      if (!g || !confirm(`Delete ${nameOf(g)}?`)) return;
      appData.family_goals = goals().filter((x) => x !== g);
      (appData.investments || []).forEach((h) => { if (h.goal_id != null && h.goal_id !== "") h.goal_id = String(h.goal_id).split(/[,;|]/).map((x) => x.trim()).filter((x) => x && x !== String(g.id)).join(","); });
      syncGoalSegments(); saveAll(); renderAll(); toast("Deleted");
    }));
  }

  /* ---------- the form ---------- */
  function goalForm(id, prefill = {}) {
    const g = id ? goals().find((x) => String(x.id) === String(id)) : null;
    const d = Object.assign({ kind: "other", in_plan: true }, prefill, g || {});
    const k = kindOf(d);
    const rel = d.kind === "parents" ? ["parent"] : d.kind === "college" || d.kind === "wedding" ? ["child"] : null;
    const ppl = family().filter((m) => m.relation !== "huf" && (!rel || rel.includes(m.relation)));
    const others = family().filter((m) => m.relation !== "huf" && rel && !rel.includes(m.relation));
    const byAge = d.kind === "college" || d.kind === "wedding";
    const repeats = !byAge;
    const cats = expCats(), cur = catOf(d), catList = cats.includes(cur) ? cats : [cur].concat(cats);
    $g("#modal-title").textContent = g ? `Edit ${nameOf(g)}` : `Add: ${k.label}`;
    $g("#modal-body").innerHTML = `
      <div class="form-grid">
        <div class="form-row"><label>Name</label><input type="text" id="gf-name" value="${esc(d.name || "")}" placeholder="${esc(defaultName(d))}"></div>
        <div class="form-row"><label>${byAge ? "For" : "For (optional)"}</label><select id="gf-who"><option value="">${byAge ? "Pick…" : "—"}</option>
          ${ppl.map((m) => `<option value="${esc(m.id)}" ${String(d.member_id) === String(m.id) ? "selected" : ""}>${esc(nameOfM(m))}${birthOfM(m) ? ` (born ${birthOfM(m)})` : ""}</option>`).join("")}
          ${others.length ? `<optgroup label="Others">${others.map((m) => `<option value="${esc(m.id)}" ${String(d.member_id) === String(m.id) ? "selected" : ""}>${esc(nameOfM(m))}</option>`).join("")}</optgroup>` : ""}</select>
          ${byAge && !ppl.length ? `<p class="muted small">Add your ${d.kind === "parents" ? "parents" : "children"} on Family &amp; cover, or give a birth year below.</p>` : ""}</div>
        ${byAge ? `<div class="form-row"><label>Or born in (year)</label><input type="number" id="gf-born" min="1950" max="${y0()}" value="${esc(d.birth_year || "")}"></div>
          <div class="form-row"><label>${d.kind === "college" ? "Starts at age" : "At age"}</label><input type="number" id="gf-age" min="0" max="60" value="${esc(has(d.start_age) ? d.start_age : d.kind === "college" ? 18 : 27)}"></div>
          ${d.kind === "college" ? `<div class="form-row"><label>For how many years</label><input type="number" id="gf-years" min="1" max="10" value="${esc(d.years || 4)}"></div>` : ""}` : ""}
        <div class="form-row"><label>${d.kind === "college" ? "Cost per year, today (₹ lakh)" : d.kind === "car" ? "Car price, today (₹ lakh)" : "Cost, today (₹ lakh)"}</label><input type="number" id="gf-cost" min="0" step="0.5" value="${esc(has(d.cost_lakh) ? d.cost_lakh : k.cost)}"></div>
        <div class="form-row"><label>Rises (% a year)</label><input type="number" id="gf-infl" min="0" max="20" step="0.5" value="${esc(has(d.inflation_pct) ? d.inflation_pct : k.infl)}"></div>
        ${repeats ? `<div class="form-row"><label>${d.kind === "car" ? "Next purchase (year)" : "Year"}</label><input type="number" id="gf-first" min="${y0()}" max="2120" value="${esc(d.first_year || y0() + 1)}"></div>
          <div class="form-row"><label>Repeat every (years)</label><input type="number" id="gf-every" min="0" max="50" value="${esc(has(d.every_years) ? d.every_years : d.kind === "car" ? 10 : d.kind === "parents" ? 3 : "")}" placeholder="blank = once"></div>
          ${d.kind === "car" ? `<div class="form-row"><label>Until your age</label><input type="number" id="gf-lastage" min="30" max="100" value="${esc(has(d.last_age) ? d.last_age : 75)}"></div>
            <div class="form-row"><label>Old car sells for (% of price)</label><input type="number" id="gf-resale" min="0" max="90" value="${esc(has(d.resale_pct) ? d.resale_pct : 25)}"></div>`
          : d.kind === "parents" ? `<div class="form-row"><label>Until their age</label><input type="number" id="gf-lastage" min="50" max="110" value="${esc(has(d.last_age) ? d.last_age : 90)}"></div>`
          : `<div class="form-row"><label>Until (year)</label><input type="number" id="gf-last" min="${y0()}" max="2120" value="${esc(d.last_year || "")}" placeholder="blank = end of plan"></div>`}` : ""}
      </div>
      <div class="form-row"><label class="fm-check"><input type="checkbox" id="gf-inplan" ${yes(d.in_plan) ? "checked" : ""}> Count it in my plan</label></div>
      <div class="form-row gf-cat"><label>Planned Expenses category</label><select id="gf-cat">${catList.map((c) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(c)}${cats.includes(c) ? "" : " (new)"}</option>`).join("")}</select></div>
      <div class="form-row"><label>Notes</label><input type="text" id="gf-notes" value="${esc(d.notes || "")}"></div>
      <p class="muted small" id="gf-preview"></p>`;
    $g("#modal").classList.remove("hidden");
    const v = (s) => { const el = $g("#modal-body " + s); return el ? (el.type === "checkbox" ? el.checked : String(el.value).trim()) : ""; };
    const read = () => Object.assign({}, g || {}, {
      kind: d.kind, name: v("#gf-name"), member_id: v("#gf-who"), birth_year: num(v("#gf-born")) || "",
      start_age: byAge && v("#gf-age") !== "" ? num(v("#gf-age")) : "", years: d.kind === "college" ? num(v("#gf-years")) || 4 : "",
      first_year: repeats ? num(v("#gf-first")) || "" : "", every_years: repeats && v("#gf-every") !== "" ? num(v("#gf-every")) : "",
      last_year: repeats && v("#gf-last") !== "" ? num(v("#gf-last")) : "", last_age: v("#gf-lastage") !== "" ? num(v("#gf-lastage")) : "",
      cost_lakh: num(v("#gf-cost")), inflation_pct: v("#gf-infl") === "" ? "" : num(v("#gf-infl")), resale_pct: d.kind === "car" ? num(v("#gf-resale")) : "",
      in_plan: !!v("#gf-inplan"), plan_category: v("#gf-cat"), notes: v("#gf-notes")
    });
    const preview = () => {
      const t = read(), occ = occurrences(t);
      const el = $g("#gf-preview");
      if (el) el.innerHTML = occ.length ? `${esc(whenText(t))}: ${occ.slice(0, 4).map((o) => `${o.year} ${fmtINR(o.amount)}`).join(" · ")}${occ.length > 4 ? ` … ${occ.length} times, ${fmtINR(occ.reduce((s, o) => s + o.amount, 0))} in all` : ""}` : (byAge ? "Pick who it's for, or give a birth year." : "Set a cost and a year.");
      const c = $g("#modal-body .gf-cat"); if (c) c.hidden = !v("#gf-inplan");
    };
    $g("#modal-body").querySelectorAll("input, select").forEach((el) => el.addEventListener("input", preview));
    $g("#modal-body").querySelectorAll("select, input[type=checkbox]").forEach((el) => el.addEventListener("change", preview));
    preview();
    $g("#modal-save").onclick = () => {
      const row = read();
      if (!(row.cost_lakh > 0)) { toast("Add the cost", "error"); return; }
      if (byAge && !memberOf(row) && !num(row.birth_year)) { toast("Pick who it's for, or give a birth year", "error"); return; }
      if (row.first_year && row.first_year < y0()) { toast("Pick this year or later", "error"); return; }
      if (g) Object.assign(g, row); else goals().push(Object.assign(row, { id: nextId(goals()) }));
      syncGoalSegments(); saveAll(); closeModal(); renderAll(); toast(g ? "Updated" : "Added");
    };
  }

  window.VaultGoals = { render, syncGoalSegments, occurrences, schedule, nameOf };
})();
