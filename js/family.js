/* Vault — Family & cover.
   Who's in your family, the insurance that protects them (health, term life, accident, disability,
   critical illness) and the money set aside for emergencies. Everything is saved in your account
   (tables "family" and "policies"; emergency choices in Settings' assumptions).
   - Health premiums you mark "Add to my plan" become rows in your plan (Planned Expenses, category
     "Insurance (your policies)"), rising every year, for life. An employer group cover can carry what your
     own cover would cost: that row starts the year after you stop working.
   - The term-cover check uses your own plan: "if this person's income stopped this year, what payout keeps
     the family's plan from running short?"
   General information from your own numbers, not financial advice. */
(function () {
  "use strict";
  const REL = { self: "You", spouse: "Spouse", child: "Child", parent: "Parent", sibling: "Sibling", other: "Other", huf: "HUF" };
  const HEALTH = { floater: "Family floater", individual: "Individual", topup: "Top-up", super_topup: "Super top-up", employer: "Employer group" };
  const TYPES = { health: "Health", term: "Term life", accident: "Personal accident", disability: "Disability income", critical: "Critical illness" };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // Premium rows go into one of your own Planned Expenses categories: the one picked on the policy, else your "Insurance" category
  const expCats = () => [...new Set((appData.projection_segments || []).filter((s) => s.type === "expense" && !/^(policies|goals)/.test(String(s.contrib_source || ""))).map((s) => String(s.category || "").trim()).filter(Boolean))];
  function defaultCat(p) {
    const cats = expCats(), find = (re) => cats.find((c) => re.test(c));
    return find(/insur/i) || (p.type === "health" && find(/^health/i)) || "Insurance";
  }
  const catOf = (p) => String(p.plan_category || "").trim() || defaultCat(p);
  const $f = (s, c = document) => c.querySelector(s);
  const esc = (s) => escapeHtml(String(s == null ? "" : s));
  const y0 = () => new Date().getFullYear();
  const yes = (v) => v === true || v === "true" || v === "yes" || v === 1 || v === "1";
  const idsOf = (v) => String(v == null ? "" : v).split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
  const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? 0 : Number(v));
  const members = () => appData.family || (appData.family = []);
  const policies = () => appData.policies || (appData.policies = []);
  const people = () => members().filter((m) => m.relation !== "huf");
  const nameOf = (m) => (m ? (m.relation === "self" ? (m.name || "You") : (m.name || REL[m.relation] || "Someone")) : "");
  const birthOf = (m) => (m.relation === "self" ? num(m.birth_year) || num((appData.assumptions || {}).birth_year) : num(m.birth_year));
  const ageOf = (m) => { const b = birthOf(m); return b ? y0() - b : null; };
  const planEnd = () => y0() + (num((appData.assumptions || {}).years) || 40);
  const L = (lakh) => fmtINR(num(lakh) * 100000);
  const R = (v) => (Math.abs(num(v)) < 100000 ? "₹" + Math.round(num(v)).toLocaleString("en-IN") : fmtINR(num(v)));   // small amounts in rupees
  const whose = (m) => (m.relation === "self" ? "your" : `${nameOf(m)}'s`);
  const isTop = (p) => p.plan_type === "topup" || p.plan_type === "super_topup";
  const growthOf = (p) => (p.premium_growth_pct !== "" && p.premium_growth_pct != null && !isNaN(Number(p.premium_growth_pct)) ? Number(p.premium_growth_pct) : p.type === "health" ? 10 : 0);
  const labelOf = (p) => p.name || [p.insurer, p.type === "health" ? HEALTH[p.plan_type] || "Health cover" : TYPES[p.type]].filter(Boolean).join(" ") || "Policy";
  const coveredBy = (m) => policies().filter((p) => idsOf(p.members).includes(String(m.id)));
  const crore = (lakh) => (num(lakh) >= 100 ? `₹${+(num(lakh) / 100).toFixed(2)} Cr` : `₹${+num(lakh).toFixed(2)}L`);
  // What a premium row says in Planned Expenses: type, cover, who, end, renewal
  const detailsOf = (p) => [p.type === "health" ? HEALTH[p.plan_type] || "Health" : TYPES[p.type] || p.type, `${crore(p.cover_lakh)} cover`,
    whoOf(p, true) ? `${p.type === "health" ? "covers" : "insured"}: ${whoOf(p, true)}` : "", p.insurer || "",
    num(p.end_year) ? `until ${num(p.end_year)}` : p.type === "health" ? "for life" : "", num(p.renewal_month) ? `renews ${MONTHS[num(p.renewal_month) - 1]}` : ""].filter(Boolean).join(" · ");
  const whoOf = (p, all) => { const ns = idsOf(p.members).map((id) => members().find((m) => String(m.id) === id)).filter(Boolean).map(nameOf); return !all && ns.length > 2 ? `${ns.slice(0, 2).join(", ")} +${ns.length - 2}` : ns.join(", "); };

  /* ---------- your plan: premium rows ---------- */
  // Keeps one plan row per policy whose premium you add to your plan (and one for an employer cover's replacement)
  function syncPolicySegments() {
    if (!appData.projection_segments) appData.projection_segments = [];
    const segs = appData.projection_segments, y = y0(), end = planEnd(), want = [];
    policies().forEach((p) => {
      const prem = num(p.premium), g = growthOf(p), label = labelOf(p);
      if (yes(p.in_plan) && prem > 0) {
        want.push({ id: "pol-" + p.id, name: `${label} premium${whoOf(p) ? ` · ${whoOf(p)}` : ""}`, type: "expense", monthly_amount: +(prem / 12).toFixed(2), annual_amount: prem,
          yoy_growth_pct: g, return_pct: 0, start_year: Math.max(y, num(p.start_year) || y), end_year: num(p.end_year) || end, current_balance: 0,
          category: catOf(p), contrib_source: "policies", notes: detailsOf(p) });
      }
      const aw = num(p.after_work_premium);
      if (p.type === "health" && p.plan_type === "employer" && aw > 0) {
        want.push({ id: "polw-" + p.id, name: "Own health cover after work (instead of " + label + ")", type: "expense", monthly_amount: +(aw / 12).toFixed(2), annual_amount: aw,
          yoy_growth_pct: g, return_pct: 0, start_year: y, end_year: end, current_balance: 0,
          category: catOf(p), contrib_source: "policies-after-work", notes: `Your own health cover once ${labelOf(p)} ends · starts the year after you stop working` });
      }
    });
    const mine = (s) => /^policies/.test(String(s.contrib_source || ""));
    const old = segs.filter(mine);
    const same = old.length === want.length && want.every((w) => { const o = old.find((x) => String(x.id) === w.id); return o && Object.keys(w).every((k) => String(o[k]) === String(w[k])); });
    if (same) return false;
    for (let i = segs.length - 1; i >= 0; i--) if (mine(segs[i])) segs.splice(i, 1);
    want.forEach((w) => segs.push(w));
    return true;
  }

  /* ---------- counted twice? ---------- */
  // A premium added to your plan here may already be inside a line you made yourself (e.g. "Life Term Insurance").
  const INSURANCE_RE = /insur|mediclaim|term plan|life cover|\blic\b|premium|policy/i, HEALTH_RE = /health|medi/i;
  // Car, bike, home, travel… insurance you add yourself isn't one of these policies, even in the same category
  const OTHER_COVER_RE = /\b(car|cars|bike|bikes|motor|vehicle|two[- ]?wheeler|scooter|home|house|flat|property|fire|travel|pet|pets|gadget|mobile|phone|laptop|shop)\b/i;
  const manualLine = (s) => s.type === "expense" && !/^(policies|goals)/.test(String(s.contrib_source || "")) && effectiveAnnual(s) > 0 && !OTHER_COVER_RE.test(String(s.name || ""));
  function overlaps() {
    const pols = policies().filter((p) => yes(p.in_plan) && num(p.premium) > 0);
    if (!pols.length) return null;
    const lines = (appData.projection_segments || []).filter(manualLine).filter((s) => INSURANCE_RE.test(`${s.name} ${s.category || ""} ${s.notes || ""}`));
    const hits = (p, s) => { const t = `${s.name} ${s.category || ""} ${s.notes || ""}`, h = HEALTH_RE.test(t); return p.type === "health" ? h : (!h || /term|life|\blic\b/i.test(t)); };
    const P = pols.filter((p) => lines.some((l) => hits(p, l))), Ls = lines.filter((l) => pols.some((p) => hits(p, l)));
    if (!P.length) return null;
    const sig = P.map((p) => p.id).sort().join(",") + "|" + Ls.map((l) => l.id).sort().join(",");
    if ((appData.assumptions || {}).policy_overlap_ok === sig) return null;
    return { pols: P, lines: Ls, sum: P.reduce((t, p) => t + num(p.premium), 0), sig };
  }
  function overlapHtml(o) {
    const one = o.lines.length === 1 ? o.lines[0] : null;
    const canTake = one && effectiveAnnual(one) > o.sum + 1 && !(appData.projection_segment_yearly || []).some((r) => String(r.segment_id) === String(one.id));
    return `<div class="card fam-notice" id="fam-overlap">
      <b>Counted twice?</b> ${o.pols.length === 1 ? "This premium is" : "These premiums are"} in your plan from here: ${o.pols.map((p) => `${esc(labelOf(p))}${whoOf(p) ? ` (${esc(whoOf(p))})` : ""} ${R(p.premium)} a year`).join(", ")}.
      Your own Planned Expenses also have ${o.lines.map((l) => `<b>${esc(l.name)}</b> (${R(effectiveAnnual(l))} a year${l.end_year ? ` until ${esc(l.end_year)}` : ""})`).join(", ")}. If ${o.lines.length === 1 ? "that line" : "those lines"} already ${o.pols.length === 1 ? "pays it" : "pay them"}, they're counted twice.
      <div class="fam-notice-acts">
        ${canTake ? `<button class="btn btn-sm" data-overlap="take">Take ${R(o.sum)} off “${esc(one.name)}”</button>` : ""}
        <button class="btn btn-sm${canTake ? " ghost" : ""}" data-overlap="out">Keep ${o.pols.length === 1 ? "this premium" : "these premiums"} out of my plan</button>
        <button class="btn btn-sm ghost" data-overlap="ok">They're different: keep both</button>
      </div>
      ${canTake ? `<p class="muted small">Taking it off the line keeps each policy's own end year in your plan; the line keeps the rest (${R(effectiveAnnual(one) - o.sum)} a year).</p>` : ""}
    </div>`;
  }
  function fixOverlap(kind) {
    const o = overlaps();
    if (!o) return;
    if (kind === "out") { o.pols.forEach((p) => { p.in_plan = false; }); toast("Kept out of your plan: your own line pays them"); }
    else if (kind === "ok") { appData.assumptions = Object.assign({}, appData.assumptions, { policy_overlap_ok: o.sig }); toast("Keeping both"); }
    else if (kind === "take") {
      const l = o.lines[0], left = Math.max(0, effectiveAnnual(l) - o.sum);
      l.annual_amount = Math.round(left);
      l.monthly_amount = Number(l.monthly_amount || 0) > 0 ? +(left / 12).toFixed(2) : 0;
      appData.assumptions = Object.assign({}, appData.assumptions, { policy_overlap_ok: o.sig });   // sorted: don't ask again for these
      toast(`Took ${R(o.sum)} off “${l.name}”`);
    }
    syncPolicySegments(); saveAll(); renderAll();
  }

  /* ---------- life cover: what the family would need ---------- */
  const workRows = () => (appData.projection_segments || []).filter((s) => s.type === "income" && isWorkIncome(s) && effectiveAnnual(s) > 0);
  function incomeOf(m) {
    const work = workRows().map((s) => String(s.id));
    const own = idsOf(m.income_ids).filter((id) => work.includes(id));
    if (own.length) return own;
    const earners = members().filter((x) => yes(x.earns));
    return earners.length <= 1 && (yes(m.earns) || m.relation === "self") ? work : [];
  }
  let needCache = { key: "", val: {} };
  // The smallest payout (to the nearest ₹1 lakh) that keeps the plan from running short if this person's income stopped this year
  function needFor(m) {
    const mine = incomeOf(m);
    if (!mine.length) return { need: null, mine };
    const key = JSON.stringify([appData.projection_segments, appData.investments, appData.loans, appData.assumptions, appData.projection_segment_yearly, m.id, mine]);
    if (needCache.key !== key.length + ":" + key.slice(0, 2000) + key.slice(-2000)) needCache = { key: key.length + ":" + key.slice(0, 2000) + key.slice(-2000), val: {} };
    if (needCache.val[m.id]) return needCache.val[m.id];
    const keep = workRows().map((s) => String(s.id)).filter((id) => !mine.includes(id));
    const ok = (P) => !simulatePlan({ payOffLoans: true, stopAfter: y0(), keepIncome: keep, extraCash: P }).some((r) => r.unpaid > 0);
    let out;
    if (ok(0)) out = { need: 0, mine };
    else {
      let hi = 1e7;
      while (!ok(hi) && hi < 2e10) hi *= 2;
      if (!ok(hi)) out = { need: Infinity, mine };
      else {
        let lo = 0;
        for (let k = 0; k < 16 && hi - lo > 50000; k++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
        out = { need: Math.ceil(hi / 100000) * 100000, mine };
      }
    }
    needCache.val[m.id] = out;
    return out;
  }

  /* ---------- emergency money ---------- */
  const EM = () => Object.assign({ months: 6, ids: [], parent_lakh: "", parent_ids: [] }, (appData.assumptions || {}).emergency || {});
  function setEM(patch) {
    appData.assumptions = Object.assign({}, appData.assumptions, { emergency: Object.assign(EM(), patch) });
    saveAll(); render();
  }
  const valueOf = (h) => num(h.current_value_lakh) * 100000;
  const monthlySpend = () => (appData.projection_segments || []).filter((s) => s.type === "expense").reduce((t, s) => t + contribAtYear(s, y0()), 0) / 12;
  function emergencyPicks(ids, fallback) {
    const hs = appData.investments || [];
    const picked = idsOf(Array.isArray(ids) ? ids.join(",") : ids);
    if (picked.length) return hs.filter((h) => picked.includes(String(h.id)));
    return fallback ? hs.filter((h) => holdingCategoryKey(h.category) === "Savings") : [];
  }

  /* ---------- the page ---------- */
  function render() {
    const root = $f("#family-root");
    if (!root) return;
    syncPolicySegments();
    const ms = members(), ps = policies();
    const fi = (() => { try { return fiAnalysis(); } catch (e) { return null; } })();
    const stopYear = fi && fi.stopAfter != null ? fi.stopAfter : lastWorkYear();
    const fiTxt = fi && fi.stopAfter != null ? `FI after ${fi.stopAfter}` : `your work income ends after ${lastWorkYear()}`;
    const ppl = people();
    // ---- health per person
    const healthRows = ppl.map((m) => {
      const list = coveredBy(m).filter((p) => p.type === "health");
      const base = list.filter((p) => !isTop(p)), tops = list.filter(isTop);
      const own = base.filter((p) => p.plan_type !== "employer"), emp = base.filter((p) => p.plan_type === "employer");
      const flags = [];
      const age = ageOf(m);
      if (!list.length) flags.push({ bad: true, t: m.relation === "parent" || (age != null && age >= 60) ? "Not covered. Senior plans can be bought at any age now." : "Not covered" });
      else {
        if (emp.length && !own.length) {
          const left = stopYear - y0();
          flags.push({ bad: left <= 3, t: `Only your employer's cover: it ends when you stop working (${fiTxt}).${left <= 3 ? " Buy your own now: waiting periods can be up to 3 years." : " Buy your own at least 3 years before that, for the waiting periods."}` });
        }
        if (tops.length && !base.length) flags.push({ bad: true, t: "A top-up pays only above its deductible: add a base cover." });
        tops.forEach((p) => { const b = base.reduce((t, x) => t + num(x.cover_lakh), 0); if (num(p.deductible_lakh) > b + 0.001) flags.push({ bad: false, t: `${labelOf(p)} starts paying above ${L(p.deductible_lakh)}; base cover is ${L(b)}.` }); });
      }
      return { m, age, list, baseCover: base.reduce((t, p) => t + num(p.cover_lakh), 0), topCover: tops.reduce((t, p) => t + num(p.cover_lakh), 0), flags };
    });
    const covered = healthRows.filter((r) => r.list.length).length;
    // ---- life cover per earner
    const earners = ms.filter((m) => m.relation !== "huf" && (yes(m.earns) || (m.relation === "self" && !ms.some((x) => yes(x.earns)) && workRows().length)));
    const lifeRows = earners.map((m) => {
      const n = needFor(m);
      const held = coveredBy(m).filter((p) => p.type === "term");
      const cover = held.reduce((t, p) => t + num(p.cover_lakh) * 100000, 0);
      const acc = coveredBy(m).filter((p) => p.type === "accident" || p.type === "disability");
      const endsEarly = held.filter((p) => num(p.end_year) && num(p.end_year) < stopYear);
      return { m, n, held, cover, acc, endsEarly };
    });
    const em = EM(), spend = monthlySpend();
    const emH = emergencyPicks(em.ids, true), emHave = emH.reduce((t, h) => t + valueOf(h), 0);
    const emTarget = spend * num(em.months || 6), emMonths = spend > 0 ? emHave / spend : 0;
    const parents = ppl.filter((m) => m.relation === "parent");
    const pH = emergencyPicks(em.parent_ids, false), pHave = pH.reduce((t, h) => t + valueOf(h), 0);
    const pTarget = num(em.parent_lakh) * 100000 * parents.length;
    const lifeTile = (() => {
      if (!lifeRows.length) return { v: "—", s: "add who earns", cls: "" };
      const gaps = lifeRows.filter((r) => r.n.need && r.cover < r.n.need);
      if (gaps.length) return { v: fmtINR(gaps.reduce((t, r) => t + (r.n.need === Infinity ? 0 : r.n.need - r.cover), 0)), s: "more cover needed", cls: "text-danger" };
      return { v: "OK", s: "cover meets the need", cls: "text-success" };
    })();
    // ---- page
    const tile = (label, value, sub, cls) => `<div class="summary"><span class="label">${label}</span><span class="value ${cls || ""}">${value}<span class="summary-sub">${sub}</span></span></div>`;
    const tiles = `<div class="summary-row fam-tiles">
      ${tile("Health cover", ppl.length ? `${covered} of ${ppl.length}` : "—", ppl.length ? "people covered" : "add your family", ppl.length ? (covered < ppl.length ? "text-danger" : "text-success") : "")}
      ${tile("Life cover", lifeTile.v, lifeTile.s, lifeTile.cls)}
      ${tile("Emergency fund", spend > 0 ? `${emMonths >= 10 ? Math.round(emMonths) : (+emMonths.toFixed(1))} months` : "—", `target ${num(em.months || 6)} months · ${fmtINR(emTarget)}`, spend > 0 ? (emMonths + 0.05 < num(em.months || 6) ? "text-danger" : "text-success") : "")}
      ${tile("Parents' health reserve", pTarget ? fmtINR(pHave) : "—", pTarget ? `of ${fmtINR(pTarget)}` : parents.length ? "set an amount below" : "no parents added", pTarget && pHave < pTarget ? "text-danger" : "")}
    </div>`;
    const famCard = `
      <div class="card" id="fam-members">
        <div class="card-head"><h3>Your family</h3><button class="btn btn-sm" data-fam-add="member">+ Add someone</button></div>
        ${ms.length ? `<div class="table-scroll"><table class="data-table fam-table">
          <thead><tr><th>Name</th><th>Relation</th><th class="num">Born</th><th class="num">Age</th><th>Earns</th><th>Separate taxpayer</th><th>Health cover</th><th></th></tr></thead>
          <tbody>${ms.map((m) => {
            const hc = m.relation === "huf" ? "" : coveredBy(m).filter((p) => p.type === "health").map((p) => `<span class="fam-chip">${esc(labelOf(p))}</span>`).join("") || `<span class="text-danger small">none</span>`;
            const inc = yes(m.earns) ? `Yes${num(m.earns_until) ? ` · until ${num(m.earns_until)}` : ""}` : `<span class="muted">—</span>`;
            return `<tr data-member="${esc(m.id)}"><td><b>${esc(nameOf(m))}</b></td><td>${esc(REL[m.relation] || m.relation || "")}</td><td class="num">${birthOf(m) || `<span class="muted">—</span>`}</td><td class="num">${ageOf(m) == null ? `<span class="muted">—</span>` : ageOf(m)}</td><td>${m.relation === "huf" ? "" : inc}</td><td>${yes(m.taxpayer) ? "Yes" : `<span class="muted">No</span>`}</td><td>${hc}</td>
              <td class="actions"><button class="btn-mini" data-fam-edit="${esc(m.id)}" title="Edit">✎</button><button class="btn-mini danger" data-fam-del="${esc(m.id)}" title="Remove">🗑</button></td></tr>`;
          }).join("")}</tbody></table></div>`
        : `<div class="fam-empty"><p>Add the people in your family. Their ages are used for health cover and kids' plans, and each one can be an owner of holdings.</p>
            <div class="fam-quick">${["self", "spouse", "child", "parent", "huf"].filter((r) => r !== "self" || !ms.some((m) => m.relation === "self")).map((r) => `<button class="btn btn-sm ghost" data-fam-quick="${r}">+ ${r === "self" ? "You" : REL[r]}</button>`).join("")}
            ${typeof getInvestmentOwners === "function" && getInvestmentOwners().length ? `<button class="btn btn-sm" data-fam-owners>Start from your holdings' owners (${esc(getInvestmentOwners().join(", "))})</button>` : ""}</div></div>`}
      </div>`;
    const polTable = (list, kind) => list.length ? `<div class="table-scroll"><table class="data-table fam-table fam-pol">
        <thead><tr><th>Policy</th><th>Type</th><th>${kind === "health" ? "Covers" : "Insured"}</th><th class="num">Cover</th><th class="num">Premium / yr</th><th>Renews</th><th>Ends</th><th>In plan</th><th></th></tr></thead>
        <tbody>${list.map((p) => `<tr data-policy="${esc(p.id)}"><td><b>${esc(labelOf(p))}</b>${p.insurer && p.name ? `<span class="fam-sub">${esc(p.insurer)}</span>` : ""}${p.nominee ? `<span class="fam-sub">Nominee: ${esc(p.nominee)}</span>` : ""}${num(p.after_work_premium) ? `<span class="fam-sub">After work, own cover ≈ ${R(p.after_work_premium)} a year</span>` : ""}</td>
          <td>${esc(p.type === "health" ? HEALTH[p.plan_type] || "Health" : TYPES[p.type] || p.type)}${isTop(p) && num(p.deductible_lakh) ? `<span class="fam-sub">above ${L(p.deductible_lakh)}</span>` : ""}</td>
          <td>${idsOf(p.members).map((id) => members().find((m) => String(m.id) === id)).filter(Boolean).map((m) => esc(nameOf(m))).join(", ") || `<span class="text-danger small">nobody picked</span>`}</td>
          <td class="num"><b>${L(p.cover_lakh)}</b></td>
          <td class="num">${num(p.premium) ? R(p.premium) : `<span class="muted">${p.plan_type === "employer" ? "employer pays" : "—"}</span>`}${growthOf(p) && num(p.premium) ? `<span class="fam-sub">+${growthOf(p)}% a year</span>` : ""}</td>
          <td>${num(p.renewal_month) ? MONTHS[num(p.renewal_month) - 1] : `<span class="muted">—</span>`}</td>
          <td>${p.plan_type === "employer" ? "When you stop working" : num(p.end_year) || (p.type === "health" ? "For life" : `<span class="muted">—</span>`)}</td>
          <td>${yes(p.in_plan) ? "Yes" : num(p.after_work_premium) ? "After work" : `<span class="muted">No</span>`}${yes(p.in_plan) || num(p.after_work_premium) ? `<span class="fam-sub">in ${esc(catOf(p))}</span>` : ""}</td>
          <td class="actions"><button class="btn-mini" data-pol-edit="${esc(p.id)}" title="Edit">✎</button><button class="btn-mini danger" data-pol-del="${esc(p.id)}" title="Delete">🗑</button></td></tr>`).join("")}</tbody></table></div>` : "";
    const healthPols = ps.filter((p) => p.type === "health");
    const healthCard = `
      <div class="card" id="fam-health">
        <div class="card-head"><h3>Health cover</h3><button class="btn btn-sm" data-pol-add="health">+ Add health policy</button></div>
        ${ppl.length ? `<div class="table-scroll"><table class="data-table fam-table">
          <thead><tr><th>Person</th><th class="num">Age</th><th class="num">Base cover</th><th class="num">Top-up</th><th>Check</th></tr></thead>
          <tbody>${healthRows.map((r) => `<tr><td><b>${esc(nameOf(r.m))}</b></td><td class="num">${r.age == null ? "—" : r.age}</td><td class="num">${r.baseCover ? L(r.baseCover) : "—"}</td><td class="num">${r.topCover ? L(r.topCover) : "—"}</td>
            <td>${r.flags.length ? r.flags.map((f) => `<span class="fam-flag ${f.bad ? "bad" : "warn"}">${esc(f.t)}</span>`).join("") : `<span class="text-success">Covered</span>`}</td></tr>`).join("")}</tbody></table></div>
          <p class="muted small">A family floater is shared: one big claim uses it up for everyone that year. Premiums marked <b>In plan</b> are added to your plan, in the Planned Expenses category shown, and rise every year, for life.</p>`
        : `<p class="muted">Add your family first, then the policies that cover them.</p>`}
        ${polTable(healthPols, "health")}
      </div>`;
    const termPols = ps.filter((p) => p.type === "term");
    const lifeCard = `
      <div class="card" id="fam-life">
        <div class="card-head"><h3>Life cover (term)</h3><button class="btn btn-sm" data-pol-add="term">+ Add term policy</button></div>
        ${lifeRows.length ? lifeRows.map((r) => {
          const nm = esc(nameOf(r.m));
          if (r.n.need == null) return `<div class="fam-life"><b>${nm}</b>: pick which income rows are ${esc(whose(r.m))} (✎ in Your family) to work out the cover needed.</div>`;
          const gap = r.n.need === Infinity ? null : r.n.need - r.cover;
          return `<div class="fam-life">
            <div class="fam-life-top"><b>${nm}</b>${r.n.need === 0 ? `<span class="text-success">Your money already carries the family: no life cover needed.</span>`
              : r.n.need === Infinity ? `<span class="text-danger">Even a very large payout doesn't stop the plan running short: check your expenses.</span>`
              : `<span>If ${esc(whose(r.m))} income stopped this year, the family would need about <b>${fmtINR(r.n.need)}</b> to keep the plan going.</span>`}</div>
            ${r.n.need ? `<div class="fam-figs"><span><small>Needed</small><b>${r.n.need === Infinity ? "—" : fmtINR(r.n.need)}</b></span><span><small>Term cover held</small><b>${fmtINR(r.cover)}</b></span>
              <span><small>${gap > 0 ? "Short by" : "Spare"}</small><b class="${gap > 0 ? "text-danger" : "text-success"}">${gap == null ? "—" : fmtINR(Math.abs(gap))}</b></span>
              <span><small>Needed until</small><b>about ${stopYear + 1}</b></span></div>` : ""}
            ${r.endsEarly.length ? `<p class="fam-flag bad">${esc(r.endsEarly.map(labelOf).join(", "))} ends in ${r.endsEarly.map((p) => num(p.end_year)).join(", ")}, before you need it to (${stopYear + 1}).</p>` : ""}
          </div>`;
        }).join("") : `<p class="muted">Mark who earns in Your family (and which income rows are theirs) to see how much life cover the family needs.</p>`}
        <p class="muted small">Worked out with your own plan: that person's work income and new investing stop this year, everyone else's income and all family expenses continue, loans are paid off, and the payout is invested with the rest. The need falls each year and ends when you reach FI. Cover is usually bought as a term plan running until then.</p>
        ${polTable(termPols, "term")}
      </div>`;
    const accPols = ps.filter((p) => p.type === "accident" || p.type === "disability" || p.type === "critical");
    const accCard = `
      <div class="card" id="fam-accident">
        <div class="card-head"><h3>Accident, disability &amp; critical illness</h3><button class="btn btn-sm" data-pol-add="accident">+ Add policy</button></div>
        ${accPols.length ? `${lifeRows.filter((r) => r.n.need > 0 && r.n.need !== Infinity).map((r) => {
          const dis = r.acc.reduce((t, p) => t + num(p.cover_lakh) * 100000, 0);
          return dis ? `<p class="small">If an accident or illness stopped ${esc(whose(r.m))} income, the family would need about ${fmtINR(r.n.need)}. Accident and disability cover held: ${fmtINR(dis)}${dis < r.n.need ? ` <span class="text-danger">(short by ${fmtINR(r.n.need - dis)})</span>` : ` <span class="text-success">(covers it)</span>`}. Term cover pays only on death, not disability, and a disability usually raises expenses.</p>` : "";
        }).join("")}${polTable(accPols, "acc")}`
        : `<p class="muted">Personal accident cover pays if an accident causes death or disability; disability income cover replaces part of your income; critical illness cover pays a lump sum on diagnosis of listed illnesses. Add any you have.</p>`}
      </div>`;
    const holdingPicker = (key, picked, fallbackNote) => {
      const hs = (appData.investments || []).slice().sort((a, b) => valueOf(b) - valueOf(a));
      const ids = picked.map((h) => String(h.id));
      return `<details class="fam-pick"><summary>${picked.length ? `${picked.length} holding${picked.length === 1 ? "" : "s"}: ${esc(picked.slice(0, 3).map((h) => h.entity).join(", "))}${picked.length > 3 ? "…" : ""}` : "Pick holdings"}${fallbackNote ? ` <span class="muted small">${fallbackNote}</span>` : ""}</summary>
        <div class="fam-pick-list">${hs.length ? hs.map((h) => `<label><input type="checkbox" data-em-pick="${key}" value="${esc(h.id)}" ${ids.includes(String(h.id)) ? "checked" : ""}> ${esc(h.entity || "(no name)")} <span class="muted small">${esc(h.owner || "")} · ${esc(h.category || "")} · ${fmtINR(valueOf(h))}</span></label>`).join("") : `<p class="muted small">No holdings yet.</p>`}</div></details>`;
    };
    const emCard = `
      <div class="card" id="fam-emergency">
        <div class="card-head"><h3>Emergency money</h3></div>
        <div class="fam-em">
          <div>
            <h4>Emergency fund</h4>
            <div class="fam-em-row"><label class="field">Months of spending<input type="number" min="1" max="36" step="1" id="em-months" value="${num(em.months || 6)}"></label>
              <div class="fam-figs"><span><small>A month now</small><b>${R(spend)}</b></span><span><small>Target</small><b>${fmtINR(emTarget)}</b></span><span><small>You have</small><b class="${emHave + 1 < emTarget ? "text-danger" : "text-success"}">${fmtINR(emHave)}</b></span><span><small>Covers</small><b>${spend > 0 ? `${(+emMonths.toFixed(1))} months` : "—"}</b></span></div></div>
            ${holdingPicker("ids", emH, (Array.isArray(em.ids) ? em.ids : idsOf(em.ids)).length ? "" : "(your savings accounts, until you pick)")}
            ${emHave + 1 < emTarget ? `<p class="fam-flag warn">Short by ${fmtINR(emTarget - emHave)}. A sweep-in FD or liquid fund keeps it earning and quick to reach.</p>` : ""}
          </div>
          <div>
            <h4>Parents' health reserve</h4>
            <p class="muted small">For co-pays, medicines and costs before and after a hospital stay that cover doesn't pay.</p>
            <div class="fam-em-row"><label class="field">₹ lakh per parent<input type="number" min="0" step="0.5" id="em-parent" value="${em.parent_lakh === "" ? "" : num(em.parent_lakh)}" placeholder="e.g. 3"></label>
              <div class="fam-figs"><span><small>Parents</small><b>${parents.length || "—"}</b></span><span><small>Target</small><b>${pTarget ? fmtINR(pTarget) : "—"}</b></span><span><small>You have</small><b class="${pTarget && pHave + 1 < pTarget ? "text-danger" : ""}">${fmtINR(pHave)}</b></span></div></div>
            ${holdingPicker("parent_ids", pH, "")}
            ${!parents.length ? `<p class="muted small">Add your parents in Your family to set a target.</p>` : ""}
          </div>
        </div>
        <p class="muted small">Both are counted in your FI money too; this just shows how much of it is quick to reach.</p>
      </div>`;
    const ov = overlaps();
    root.innerHTML = tiles + (ov ? overlapHtml(ov) : "") + famCard + healthCard + lifeCard + accCard + emCard + `<p class="muted small fam-foot">General information from your own numbers, not financial or insurance advice.</p>`;
    wire(root);
  }

  function wire(root) {
    root.querySelectorAll("[data-fam-add]").forEach((b) => b.addEventListener("click", () => memberForm(null, {})));
    root.querySelectorAll("[data-fam-quick]").forEach((b) => b.addEventListener("click", () => memberForm(null, { relation: b.dataset.famQuick })));
    root.querySelectorAll("[data-fam-edit]").forEach((b) => b.addEventListener("click", () => memberForm(b.dataset.famEdit)));
    root.querySelectorAll("[data-fam-del]").forEach((b) => b.addEventListener("click", () => removeMember(b.dataset.famDel)));
    root.querySelectorAll("[data-fam-owners]").forEach((b) => b.addEventListener("click", fromOwners));
    root.querySelectorAll("[data-pol-add]").forEach((b) => b.addEventListener("click", () => policyForm(null, { type: b.dataset.polAdd })));
    root.querySelectorAll("[data-pol-edit]").forEach((b) => b.addEventListener("click", () => policyForm(b.dataset.polEdit)));
    root.querySelectorAll("[data-pol-del]").forEach((b) => b.addEventListener("click", () => {
      const p = policies().find((x) => String(x.id) === b.dataset.polDel);
      if (!p || !confirm(`Delete ${labelOf(p)}?`)) return;
      appData.policies = policies().filter((x) => x !== p);
      syncPolicySegments(); saveAll(); renderAll(); toast("Deleted");
    }));
    root.querySelectorAll("[data-overlap]").forEach((b) => b.addEventListener("click", () => fixOverlap(b.dataset.overlap)));
    const mo = root.querySelector("#em-months");
    if (mo) mo.addEventListener("change", () => setEM({ months: Math.min(36, Math.max(1, Math.round(num(mo.value) || 6))) }));
    const pa = root.querySelector("#em-parent");
    if (pa) pa.addEventListener("change", () => setEM({ parent_lakh: String(pa.value).trim() === "" ? "" : Math.max(0, num(pa.value)) }));
    root.querySelectorAll("[data-em-pick]").forEach((c) => c.addEventListener("change", () => {
      const key = c.dataset.emPick;
      const ids = [...root.querySelectorAll(`[data-em-pick="${key}"]:checked`)].map((x) => x.value);
      const open = c.closest("details");
      setEM({ [key]: ids });
      if (open) { const again = document.querySelector(`#family-root [data-em-pick="${key}"]`); if (again) again.closest("details").open = true; }
    }));
  }

  /* ---------- forms ---------- */
  function openForm(title, html, onSave) {
    $f("#modal-title").textContent = title;
    $f("#modal-body").innerHTML = html;
    $f("#modal").classList.remove("hidden");
    $f("#modal-save").onclick = () => { if (onSave() !== false) closeModal(); };
  }
  const val = (sel) => { const el = $f("#modal-body " + sel); return el ? (el.type === "checkbox" ? el.checked : String(el.value).trim()) : ""; };
  const checked = (name) => [...document.querySelectorAll(`#modal-body [name="${name}"]:checked`)].map((x) => x.value);

  function memberForm(id, prefill = {}) {
    const m = id ? members().find((x) => String(x.id) === String(id)) : null;
    const d = Object.assign({ relation: "spouse", taxpayer: true }, prefill, m || {});
    if (!m && d.relation === "self") { d.name = "Self"; d.birth_year = num((appData.assumptions || {}).birth_year) || ""; d.earns = true; }
    if (!m && d.relation === "child") d.taxpayer = false;
    if (!m && d.relation === "huf") { d.name = "HUF"; d.taxpayer = true; }
    const work = workRows();
    const mine = idsOf(d.income_ids);
    openForm(m ? `Edit ${nameOf(m)}` : "Add someone", `
      <div class="form-grid">
        <div class="form-row"><label>Name</label><input type="text" id="fm-name" value="${esc(d.name || "")}" placeholder="${d.relation === "self" ? "Self" : "Name"}"></div>
        <div class="form-row"><label>Relation</label><select id="fm-rel">${Object.entries(REL).map(([k, v]) => `<option value="${k}" ${d.relation === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
        <div class="form-row fm-person"><label>Birth year</label><input type="number" id="fm-born" min="1900" max="${y0()}" value="${esc(d.birth_year || "")}" placeholder="e.g. 1985"></div>
        <div class="form-row"><label>Separate taxpayer</label><label class="fm-check"><input type="checkbox" id="fm-tax" ${yes(d.taxpayer) ? "checked" : ""}> Files their own tax return</label></div>
      </div>
      <div class="fm-person">
        <div class="form-row"><label>Earns</label><label class="fm-check"><input type="checkbox" id="fm-earns" ${yes(d.earns) ? "checked" : ""}> Has work income</label></div>
        <div class="fm-earns">
          ${work.length ? `<div class="form-row"><label>Their work income rows (Future tab)</label><div class="fm-checks">${work.map((s) => `<label class="fm-check"><input type="checkbox" name="fm-inc" value="${esc(s.id)}" ${mine.includes(String(s.id)) ? "checked" : ""}> ${esc(s.name)} <span class="muted small">${fmtINR(effectiveAnnual(s))} a year · until ${esc(s.end_year || "—")}</span></label>`).join("")}</div>
            <p class="muted small">Used for the life-cover check: what happens if this income stops.</p></div>` : `<p class="muted small">Add work income on the Future tab to use the life-cover check.</p>`}
        </div>
      </div>
      <div class="form-row"><label>Notes</label><input type="text" id="fm-notes" value="${esc(d.notes || "")}"></div>
      <p class="muted small">Saved in your account. A "Separate taxpayer" will get their own tax allowances in the plan (coming next). Money gifted to a spouse is usually taxed as the giver's income.</p>`, () => {
      const rel = val("#fm-rel");
      const name = val("#fm-name") || (rel === "self" ? "Self" : rel === "huf" ? "HUF" : "");
      if (!name) { toast("Add a name", "error"); return false; }
      if (rel === "self" && members().some((x) => x.relation === "self" && x !== m)) { toast("You're already in the list", "error"); return false; }
      const born = num(val("#fm-born"));
      if (born && (born < 1900 || born > y0())) { toast("Check the birth year", "error"); return false; }
      const row = Object.assign(m || { id: nextId(members()) }, {
        name, relation: rel, birth_year: rel === "huf" ? "" : born || "", earns: rel !== "huf" && !!val("#fm-earns"),
        income_ids: rel !== "huf" && val("#fm-earns") ? checked("fm-inc").join(",") : "", taxpayer: !!val("#fm-tax"), notes: val("#fm-notes")
      });
      if (!m) members().push(row);
      if (rel === "self" && born) appData.assumptions = Object.assign({}, appData.assumptions, { birth_year: born });
      saveAll(); renderAll(); toast(m ? "Updated" : "Added");
    });
    let lastRel = d.relation;
    const sync = () => {
      const r = val("#fm-rel");
      if (!m && r !== lastRel) { const t = $f("#fm-tax"); if (t) t.checked = r !== "child"; lastRel = r; }   // children usually aren't separate taxpayers
      document.querySelectorAll("#modal-body .fm-person").forEach((el) => { el.hidden = r === "huf"; });
      const e = document.querySelector("#modal-body .fm-earns"); if (e) e.hidden = !val("#fm-earns");
    };
    $f("#fm-rel").addEventListener("change", sync); $f("#fm-earns").addEventListener("change", sync); sync();
  }
  function removeMember(id) {
    const m = members().find((x) => String(x.id) === String(id));
    if (!m || !confirm(`Remove ${nameOf(m)} from your family? Their policies stay, without them.`)) return;
    appData.family = members().filter((x) => x !== m);
    policies().forEach((p) => { p.members = idsOf(p.members).filter((x) => x !== String(m.id)).join(","); });
    saveAll(); renderAll(); toast("Removed");
  }
  function fromOwners() {
    const have = members().map((m) => nameOf(m).toLowerCase());
    let n = 0;
    getInvestmentOwners().forEach((o) => {
      if (have.includes(o.toLowerCase())) return;
      const self = /^(self|me|myself|you)$/i.test(o), huf = /\bhuf\b/i.test(o);
      if (self && members().some((m) => m.relation === "self")) return;
      members().push({ id: nextId(members()), name: o, relation: self ? "self" : huf ? "huf" : "other", birth_year: self ? num((appData.assumptions || {}).birth_year) || "" : "",
        earns: self, income_ids: "", taxpayer: true, notes: "From your holdings' owners" });
      n++;
    });
    saveAll(); renderAll();
    toast(n ? `Added ${n}. Set each one's relation and birth year with ✎.` : "Everyone's already here");
  }

  function policyForm(id, prefill = {}) {
    const p = id ? policies().find((x) => String(x.id) === String(id)) : null;
    const d = Object.assign({ type: "health", plan_type: "floater" }, prefill, p || {});
    if (!p && d.type === "accident") d.type = "accident";
    const ppl = people();
    const sel = idsOf(d.members);
    const hasInsuranceLine = (appData.projection_segments || []).some((s) => s.type === "expense" && !/^policies/.test(String(s.contrib_source || "")) && /insur/i.test(`${s.name} ${s.category || ""}`));
    openForm(p ? `Edit ${labelOf(p)}` : "Add a policy", `
      <div class="form-grid">
        <div class="form-row"><label>Type</label><select id="fp-type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${d.type === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
        <div class="form-row fp-health"><label>Health plan</label><select id="fp-plan">${Object.entries(HEALTH).map(([k, v]) => `<option value="${k}" ${d.plan_type === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
        <div class="form-row"><label>Policy name</label><input type="text" id="fp-name" value="${esc(d.name || "")}" placeholder="e.g. Family health plan"></div>
        <div class="form-row"><label>Insurer</label><input type="text" id="fp-ins" value="${esc(d.insurer || "")}"></div>
        <div class="form-row"><label>Cover (₹ lakh)</label><input type="number" id="fp-cover" min="0" step="0.5" value="${esc(d.cover_lakh || "")}" placeholder="e.g. 10"></div>
        <div class="form-row fp-top"><label>Pays above (₹ lakh)</label><input type="number" id="fp-ded" min="0" step="0.5" value="${esc(d.deductible_lakh || "")}" placeholder="deductible, e.g. 10"></div>
        <div class="form-row"><label>Premium (₹ a year)</label><input type="number" id="fp-prem" min="0" step="100" value="${esc(d.premium || "")}" placeholder="${d.plan_type === "employer" ? "0 if your employer pays" : "e.g. 25000"}"></div>
        <div class="form-row"><label>Premium rises (% a year)</label><input type="number" id="fp-grow" min="0" max="30" step="0.5" value="${esc(d.premium_growth_pct === "" || d.premium_growth_pct == null ? "" : d.premium_growth_pct)}" placeholder="${d.type === "health" ? "10" : "0"}"></div>
        <div class="form-row"><label>Renews in</label><select id="fp-month"><option value="">—</option>${MONTHS.map((mm, i) => `<option value="${i + 1}" ${num(d.renewal_month) === i + 1 ? "selected" : ""}>${mm}</option>`).join("")}</select></div>
        <div class="form-row"><label>Started (year)</label><input type="number" id="fp-start" min="1950" max="${y0() + 5}" value="${esc(d.start_year || "")}"></div>
        <div class="form-row fp-end"><label>Ends (year)</label><input type="number" id="fp-end" min="${y0()}" max="2120" value="${esc(d.end_year || "")}" placeholder="blank = for life"></div>
        <div class="form-row"><label>Nominee</label><input type="text" id="fp-nom" value="${esc(d.nominee || "")}"></div>
      </div>
      <div class="form-row"><label id="fp-who-l">Who's covered</label><div class="fm-checks">${ppl.length ? ppl.map((m) => `<label class="fm-check"><input type="checkbox" name="fp-who" value="${esc(m.id)}" ${sel.includes(String(m.id)) ? "checked" : ""}> ${esc(nameOf(m))}${ageOf(m) != null ? ` <span class="muted small">${ageOf(m)}</span>` : ""}</label>`).join("") : `<span class="muted small">Add your family first (Your family → + Add someone).</span>`}</div></div>
      <div class="form-row fp-emp"><label>Your own cover would cost (₹ a year, today)</label><input type="number" id="fp-after" min="0" step="1000" value="${esc(d.after_work_premium || "")}" placeholder="e.g. 45000">
        <p class="muted small">Employer cover ends when you stop working. This amount is added to your plan from the year after, rising each year.</p></div>
      <div class="form-row"><label class="fm-check"><input type="checkbox" id="fp-inplan" ${p ? (yes(d.in_plan) ? "checked" : "") : (d.type === "health" && d.plan_type !== "employer" ? "checked" : "")}> Add the premium to my plan</label>
        <p class="muted small" id="fp-inplan-note">${hasInsuranceLine ? `Your Planned Expenses already have ${(appData.projection_segments || []).filter(manualLine).filter((x) => /insur/i.test(`${x.name} ${x.category || ""}`)).map((x) => `“${esc(x.name)}”`).join(", ")}: leave this off for any premium that line already pays.` : "Adds a row in Planned Expenses that rises each year."}</p></div>
      <div class="form-row fp-cat"><label>Planned Expenses category</label><select id="fp-cat">${(() => {
          const cats = expCats(), cur = catOf(d), list = cats.includes(cur) ? cats : [cur].concat(cats);
          return list.map((c) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(c)}${cats.includes(c) ? "" : " (new)"}</option>`).join("");
        })()}</select><p class="muted small">Where the premium shows in Planned Expenses, next to your own rows.</p></div>
      <div class="form-row"><label>Notes</label><input type="text" id="fp-notes" value="${esc(d.notes || "")}"></div>`, () => {
      const type = val("#fp-type"), plan = type === "health" ? val("#fp-plan") : "";
      const cover = num(val("#fp-cover"));
      if (!(cover > 0)) { toast("Add the cover amount", "error"); return false; }
      const who = checked("fp-who");
      const row = Object.assign(p || { id: nextId(policies()) }, {
        type, plan_type: plan, name: val("#fp-name"), insurer: val("#fp-ins"), cover_lakh: cover,
        deductible_lakh: type === "health" && (plan === "topup" || plan === "super_topup") ? num(val("#fp-ded")) || "" : "",
        members: who.join(","), premium: num(val("#fp-prem")) || "", premium_growth_pct: val("#fp-grow") === "" ? "" : num(val("#fp-grow")),
        renewal_month: num(val("#fp-month")) || "", start_year: num(val("#fp-start")) || "",
        end_year: plan === "employer" ? "" : num(val("#fp-end")) || "", in_plan: !!val("#fp-inplan"),
        after_work_premium: plan === "employer" ? num(val("#fp-after")) || "" : "", nominee: val("#fp-nom"), notes: val("#fp-notes"), plan_category: val("#fp-cat")
      });
      if (!p) policies().push(row);
      syncPolicySegments(); saveAll(); renderAll(); toast(p ? "Updated" : "Added");
    });
    let touched = !!p;
    $f("#fp-inplan").addEventListener("change", () => { touched = true; sync(); });
    const sync = () => {
      const t = val("#fp-type"), pl = val("#fp-plan");
      if (!touched) $f("#fp-inplan").checked = t === "health" && pl !== "employer";   // health premiums go in; term & others usually sit in your own Insurance line
      const cat = $f("#modal-body .fp-cat"); if (cat) cat.hidden = !($f("#fp-inplan").checked || (t === "health" && pl === "employer"));
      document.querySelectorAll("#modal-body .fp-health").forEach((el) => { el.hidden = t !== "health"; });
      document.querySelectorAll("#modal-body .fp-top").forEach((el) => { el.hidden = !(t === "health" && (pl === "topup" || pl === "super_topup")); });
      document.querySelectorAll("#modal-body .fp-emp").forEach((el) => { el.hidden = !(t === "health" && pl === "employer"); });
      document.querySelectorAll("#modal-body .fp-end").forEach((el) => { el.hidden = t === "health" && pl === "employer"; });
      const wl = $f("#fp-who-l"); if (wl) wl.textContent = t === "health" ? "Who's covered" : "Who's insured";
    };
    $f("#fp-type").addEventListener("change", sync); $f("#fp-plan").addEventListener("change", sync); sync();
  }

  window.VaultFamily = { render, syncPolicySegments, needFor, overlaps, _monthlySpend: monthlySpend };
})();
