/* Vault admin page (admin/index.html): a read-only look at every Vault account, for Vault's owner.
 *
 * Who may read other people's accounts is decided by firestore.rules: only a signed-in Google
 * account whose verified email is the owner's (VAULT_ADMIN_EMAIL in js/firebase-config.js, and the
 * same address in firestore.rules). This page checks the same email so anyone else just sees
 * "only for Vault's owner", but the rules are what actually protect the data.
 *
 * It never writes, with one exception: "Delete this account's data" removes users/{uid} and every
 * table under it, after you type the person's email to confirm.
 * Like the app, it keeps nothing in the browser: sign-in lives in memory and Firestore's cache is off.
 */
(function () {
  "use strict";

  const FB_VERSION = "13.4.0";
  const FB_URL = (m) => "https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-" + m + ".js";
  const OWNER = String(window.VAULT_ADMIN_EMAIL || "").trim().toLowerCase();
  // The same tables as CSV_SCHEMAS in js/app.js
  const TABLES = ["investments", "loans", "real_estate", "transactions", "planned_budget", "future_projections", "reward_targets",
    "projection_segments", "projection_segment_yearly", "actual_overrides", "taxonomy", "goals", "nw_snapshots", "income_received", "family", "policies", "family_goals"];
  const TABLE_LABELS = {
    investments: "Investments", loans: "Loans", real_estate: "Real estate", transactions: "Transactions",
    planned_budget: "Budget", future_projections: "Future: year totals", reward_targets: "Card rewards",
    projection_segments: "Future: income, investments and expenses", projection_segment_yearly: "Future: per-year changes",
    actual_overrides: "Plan vs actual changes", taxonomy: "Categories", goals: "Goals", family: "Family", policies: "Insurance policies", family_goals: "Family goals", nw_snapshots: "Net worth history",
    income_received: "Money received"
  };
  const BATCH_MAX = 400;
  const S = { fb: null, me: null, users: [], filter: "", current: null };

  /* ---------------- small helpers ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => Number(v) || 0;
  function inr(rupees) {
    const v = num(rupees), a = Math.abs(v), sign = v < 0 ? "−" : "";
    if (a >= 1e7) return sign + "₹" + (a / 1e7).toFixed(2) + " Cr";
    if (a >= 1e5) return sign + "₹" + (a / 1e5).toFixed(2) + "L";
    return sign + "₹" + Math.round(a).toLocaleString("en-IN");
  }
  function toDate(v) {
    if (!v) return null;
    if (typeof v.toDate === "function") return v.toDate();
    if (typeof v.seconds === "number") return new Date(v.seconds * 1000);
    if (typeof v !== "string" && typeof v !== "number") return null;
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  const fmtDate = (v) => { const d = toDate(v); return d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"; };
  function fmtWhen(v) {
    const d = toDate(v);
    if (!d) return "—";
    const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 30) return days + " days ago";
    return fmtDate(d);
  }
  // Same as effectiveAnnual() in app.js: monthly × 12 when a monthly amount is set
  const yearly = (s) => (num(s.monthly_amount) > 0 ? num(s.monthly_amount) * 12 : num(s.annual_amount));
  const byId = (a, b) => (num(a.id) - num(b.id)) || String(a.id).localeCompare(String(b.id));

  function status(msg, isError) {
    const el = $("#admin-status");
    el.textContent = msg || "";
    el.classList.toggle("is-error", !!isError);
  }
  let toastTimer = null;
  function toast(msg) {
    const el = $("#admin-toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
  }

  /* ---------------- Firebase ---------------- */
  const config = () => window.VAULT_FIREBASE_CONFIG || {};
  const configured = () => !!(config().apiKey && config().projectId);
  async function loadFirebase() {
    if (S.fb) return S.fb;
    const [appM, authM, fsM] = await Promise.all([import(FB_URL("app")), import(FB_URL("auth")), import(FB_URL("firestore"))]);
    const app = appM.initializeApp(config(), "vault-admin");
    const auth = authM.initializeAuth(app, { persistence: authM.inMemoryPersistence, popupRedirectResolver: authM.browserPopupRedirectResolver });
    const db = fsM.initializeFirestore(app, { localCache: fsM.memoryLocalCache() });
    S.fb = { authM, fsM, auth, db };
    return S.fb;
  }
  function friendly(e) {
    const code = String((e && e.code) || (e && e.message) || e || "");
    if (/permission-denied|insufficient permissions/i.test(code)) return "Firebase didn't allow it. Publish the latest firestore.rules (it lets the owner read and delete accounts) in Firebase → Firestore → Rules.";
    if (/unauthorized-domain/.test(code)) return "This web address isn't allowed to sign in. Add " + location.hostname + " in Firebase → Authentication → Settings → Authorized domains.";
    if (/popup-blocked/.test(code)) return "Your browser blocked the Google window. Allow pop-ups for this site and try again.";
    if (/network|unavailable/.test(code)) return "Couldn't reach Firebase. Check your connection and try again.";
    return "Something went wrong (" + code + "). Try again.";
  }

  /* ---------------- sign-in ---------------- */
  async function signIn() {
    if (!configured()) { status("Firebase isn't set up yet (js/firebase-config.js).", true); return; }
    if (!OWNER) { status("No owner email is set (VAULT_ADMIN_EMAIL in js/firebase-config.js).", true); return; }
    const btn = $("#admin-signin");
    btn.disabled = true;
    status("Opening Google sign-in…");
    let fb = null;
    try {
      fb = await loadFirebase();
      const provider = new fb.authM.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const { user } = await fb.authM.signInWithPopup(fb.auth, provider);
      if (String(user.email || "").toLowerCase() !== OWNER || user.emailVerified === false) {
        await fb.authM.signOut(fb.auth);
        status("This page is only for Vault's owner. You signed in as " + (user.email || "an account with no email") + ".", true);
        btn.disabled = false;
        return;
      }
      S.me = { uid: user.uid, email: user.email };
      status("Loading accounts…");
      await loadUsers();
      $("#admin-gate").hidden = true;
      $("#admin-app").hidden = false;
      $("#admin-who").textContent = user.email;
      status("");
      renderList();
    } catch (e) {
      const code = String((e && e.code) || "");
      if (/popup-closed-by-user|cancelled-popup-request/.test(code)) status("");
      else status(friendly(e), true);
      if (fb && S.me) { try { await fb.authM.signOut(fb.auth); } catch (e2) { /* already out */ } S.me = null; }
    }
    btn.disabled = false;
  }
  async function signOut() {
    if (S.fb) { try { await S.fb.authM.signOut(S.fb.auth); } catch (e) { /* ignore */ } }
    S.me = null; S.users = []; S.current = null;
    $("#admin-app").hidden = true;
    $("#admin-gate").hidden = false;
    $("#admin-list").innerHTML = "";
    $("#admin-detail").innerHTML = "";
    status("Signed out.");
  }

  /* ---------------- all accounts ---------------- */
  async function loadUsers() {
    const { fsM, db } = S.fb;
    const snap = await fsM.getDocs(fsM.collection(db, "users"));
    S.users = snap.docs.map((d) => {
      const p = d.data() || {};
      return {
        uid: d.id, email: p.email || "", name: p.name || "", createdAt: p.createdAt, updatedAt: p.updatedAt,
        prefs: p.prefs && typeof p.prefs === "object" ? p.prefs : {},
        activity: Array.isArray(p.activity_log) ? p.activity_log : [],
        assumptions: p.assumptions && typeof p.assumptions === "object" ? p.assumptions : {}
      };
    }).sort((a, b) => ((toDate(b.updatedAt) || 0) - (toDate(a.updatedAt) || 0)) || a.email.localeCompare(b.email));
  }
  function listRowsHtml() {
    const q = S.filter.trim().toLowerCase();
    const rows = S.users.filter((u) => !q || (u.email + " " + u.name).toLowerCase().includes(q));
    if (!rows.length) return `<tr><td colspan="7" class="muted">${S.users.length ? "No account matches." : "No accounts yet."}</td></tr>`;
    return rows.map((u) => `
      <tr data-uid="${esc(u.uid)}" class="admin-row">
        <td>${esc(u.name || "—")}${S.me && u.uid === S.me.uid ? ' <span class="admin-you">you</span>' : ""}</td>
        <td>${esc(u.email || "—")}</td>
        <td>${fmtDate(u.createdAt)}</td>
        <td>${fmtWhen(u.updatedAt)}</td>
        <td>${u.activity[0] ? esc(u.activity[0].title || "") + ` <span class="muted">· ${fmtWhen(u.activity[0].ts)}</span>` : '<span class="muted">—</span>'}</td>
        <td>${u.prefs.mode === "simple" ? "Simple" : "Detailed"}</td>
        <td class="num"><button type="button" class="btn ghost btn-sm" data-view="${esc(u.uid)}">View</button></td>
      </tr>`).join("");
  }
  function renderList() {
    const list = $("#admin-list");
    $("#admin-detail").hidden = true;
    list.hidden = false;
    const now = Date.now(), month = 30 * 86400000;
    const within = (v) => { const d = toDate(v); return d && now - d.getTime() < month; };
    list.innerHTML = `
      <div class="admin-kpis">
        <div class="admin-kpi"><span>Accounts</span><b id="admin-count">${S.users.length}</b></div>
        <div class="admin-kpi"><span>Saved in the last 30 days</span><b>${S.users.filter((u) => within(u.updatedAt)).length}</b></div>
        <div class="admin-kpi"><span>Joined in the last 30 days</span><b>${S.users.filter((u) => within(u.createdAt)).length}</b></div>
      </div>
      <div class="admin-card">
        <div class="admin-card-head">
          <h2>Accounts</h2>
          <input type="search" id="admin-search" placeholder="Search name or email" value="${esc(S.filter)}" aria-label="Search accounts">
          <button type="button" class="btn ghost btn-sm" id="admin-refresh">Refresh</button>
        </div>
        <div class="table-scroll"><table class="admin-table">
          <thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Last saved</th><th>Last thing they did</th><th>Mode</th><th></th></tr></thead>
          <tbody id="admin-rows">${listRowsHtml()}</tbody>
        </table></div>
      </div>`;
    $("#admin-search").addEventListener("input", (e) => { S.filter = e.target.value; $("#admin-rows").innerHTML = listRowsHtml(); });
    $("#admin-refresh").addEventListener("click", async () => {
      try { await loadUsers(); renderList(); toast("Accounts refreshed."); } catch (e) { toast(friendly(e)); }
    });
  }

  /* ---------------- one account ---------------- */
  async function readTables(uid) {
    const { fsM, db } = S.fb;
    const snaps = await Promise.all(TABLES.map((t) => fsM.getDocs(fsM.collection(db, "users", uid, t))));
    const data = {}, docIds = {};
    TABLES.forEach((t, i) => {
      docIds[t] = snaps[i].docs.map((d) => d.id);
      data[t] = snaps[i].docs.map((d) => d.data() || {}).sort(byId);
    });
    return { data, docIds };
  }
  async function openUser(uid) {
    const u = S.users.find((x) => x.uid === uid);
    if (!u) return;
    const el = $("#admin-detail");
    $("#admin-list").hidden = true;
    el.hidden = false;
    el.innerHTML = `<div class="admin-card"><p class="muted">Loading ${esc(u.email || u.uid)}…</p></div>`;
    window.scrollTo(0, 0);
    try {
      const { data, docIds } = await readTables(uid);
      S.current = { user: u, data, docIds };
      renderDetail();
    } catch (e) {
      el.innerHTML = `<div class="admin-card"><p class="admin-error">${esc(friendly(e))}</p><button type="button" class="btn ghost btn-sm" data-back>All accounts</button></div>`;
    }
  }
  function tableHtml(rows) {
    if (!rows.length) return '<p class="muted small">Empty.</p>';
    const cols = [];
    rows.forEach((r) => Object.keys(r).forEach((k) => { if (!cols.includes(k)) cols.push(k); }));
    cols.sort((a, b) => (a === "id" ? -1 : b === "id" ? 1 : 0));
    const shown = rows.slice(0, 300);
    const cell = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
    return `<div class="table-scroll"><table class="admin-table admin-raw"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>${shown.map((r) => `<tr>${cols.map((c) => `<td>${esc(cell(r[c]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      ${rows.length > shown.length ? `<p class="muted small">Showing the first ${shown.length} of ${rows.length} rows.</p>` : ""}`;
  }
  function renderDetail() {
    const { user: u, data } = S.current;
    const el = $("#admin-detail");
    const year = new Date().getFullYear();
    const inv = data.investments.reduce((t, h) => t + num(h.current_value_lakh) * 1e5, 0);
    const prop = data.real_estate.reduce((t, p) => t + num(p.current_value), 0);
    const loans = data.loans.reduce((t, l) => t + num(l.outstanding), 0);
    const segs = data.projection_segments;
    const active = (s) => (num(s.start_year) || 0) <= year && year <= (num(s.end_year) || 9999);
    const expense = segs.filter((s) => s.type === "expense" && active(s)).reduce((t, s) => t + yearly(s), 0);
    const income = segs.filter((s) => s.type === "income" && active(s)).reduce((t, s) => t + yearly(s), 0);
    const byCat = {};
    data.investments.forEach((h) => { const c = h.category || "Other"; byCat[c] = (byCat[c] || 0) + num(h.current_value_lakh) * 1e5; });
    const tx = data.transactions.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const A = u.assumptions || {};
    const birth = num(A.birth_year) || (num(A.nps_unlock_year) ? num(A.nps_unlock_year) - 60 : 0);
    const settings = [
      ["Birth year", birth ? birth + " (age " + (year - birth) + ")" : "—"],
      ["Years to project", A.years || "—"],
      ["PF/NPS unlock year", A.nps_unlock_year || "—"],
      ["Equity → FD year", A.rebalance_year || "—"],
      ["Annuity portion", A.nps_annuity_pct != null && A.nps_annuity_pct !== "" ? A.nps_annuity_pct + "%" : "—"],
      ["Money left over", A.leftover === "savings" ? "Added to savings" : "Treated as spent"],
      ["Inflation reference", A.inflation_pct != null ? A.inflation_pct + "%" : "—"],
      ["Mode · theme", (u.prefs.mode === "simple" ? "Simple" : "Detailed") + " · " + (u.prefs.theme || "dark")]
    ];
    const rowCount = TABLES.reduce((t, k) => t + data[k].length, 0);
    const isMe = S.me && u.uid === S.me.uid;
    const pid = esc(config().projectId || "");
    el.innerHTML = `
      <div class="admin-detail-top">
        <button type="button" class="btn ghost btn-sm" data-back>← All accounts</button>
        <button type="button" class="btn danger btn-sm" id="admin-delete"${isMe ? ' disabled title="This is your own account. Use Settings → Delete All My Data in Vault."' : ""}>Delete this account's data</button>
      </div>
      <div class="admin-card">
        <h2 class="admin-person">${esc(u.name || u.email || "Account")}${isMe ? ' <span class="admin-you">you</span>' : ""}</h2>
        <p class="muted admin-meta">${esc(u.email || "no email")} · joined ${fmtDate(u.createdAt)} · last saved ${fmtWhen(u.updatedAt)} · ${rowCount} rows · ID <code>${esc(u.uid)}</code></p>
        <div class="admin-kpis">
          <div class="admin-kpi"><span>Net worth</span><b>${inr(inv + prop - loans)}</b></div>
          <div class="admin-kpi"><span>Investments</span><b>${inr(inv)}</b></div>
          <div class="admin-kpi"><span>Property</span><b>${inr(prop)}</b></div>
          <div class="admin-kpi"><span>Loans</span><b>${inr(loans)}</b></div>
          <div class="admin-kpi"><span>Planned expenses this year</span><b>${inr(expense)}</b></div>
          <div class="admin-kpi"><span>Planned income this year</span><b>${inr(income)}</b></div>
        </div>
      </div>
      <div class="admin-grid">
        <div class="admin-card">
          <h3>Investments by category</h3>
          <ul class="admin-list">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<li><span>${esc(c)}</span><b>${inr(v)}</b></li>`).join("") || '<li class="muted">None</li>'}</ul>
          <h3>Latest spending</h3>
          <ul class="admin-list">${tx.slice(0, 6).map((t) => `<li><span>${esc(t.date || "")} · ${esc(t.merchant || t.category || "")}</span><b>${inr(t.amount)}</b></li>`).join("") || '<li class="muted">None</li>'}</ul>
        </div>
        <div class="admin-card">
          <h3>Settings</h3>
          <ul class="admin-list">${settings.map(([k, v]) => `<li><span>${esc(k)}</span><b>${esc(v)}</b></li>`).join("")}</ul>
          <h3>Recent activity (Simple mode)</h3>
          <ul class="admin-list">${u.activity.slice(0, 8).map((a) => `<li><span>${esc(a.title || a.kind || "")}</span><b>${fmtWhen(a.ts)}</b></li>`).join("") || '<li class="muted">None</li>'}</ul>
        </div>
      </div>
      <div class="admin-card">
        <h3>Everything they've saved</h3>
        ${TABLES.map((t) => `<details class="admin-table-block"${data[t].length ? "" : " data-empty"}><summary>${esc(TABLE_LABELS[t] || t)} <span class="muted">· ${data[t].length}</span></summary>${tableHtml(data[t])}</details>`).join("")}
        <p class="muted small">Their Google sign-in is separate: see <a href="https://console.firebase.google.com/project/${pid}/authentication/users" target="_blank" rel="noopener">Firebase → Authentication</a>.</p>
      </div>`;
    const del = $("#admin-delete");
    if (del && !isMe) del.addEventListener("click", askDelete);
  }

  /* ---------------- delete one account's data ---------------- */
  function askDelete() {
    const { user: u, data } = S.current;
    const rowCount = TABLES.reduce((t, k) => t + data[k].length, 0);
    const box = document.createElement("div");
    box.className = "admin-modal";
    box.innerHTML = `
      <div class="admin-modal-card" role="dialog" aria-modal="true" aria-labelledby="admin-del-title">
        <h2 id="admin-del-title">Delete ${esc(u.email || "this account")}'s data?</h2>
        <p>This removes their account record and all ${rowCount} rows they've saved (investments, loans, transactions, Future tab…). It can't be undone: the project has no backups.</p>
        <p class="muted small">Their Google sign-in stays. If they sign in again, they start with an empty Vault.</p>
        <label class="field">Type their email to confirm<input type="text" id="admin-del-confirm" autocomplete="off" placeholder="${esc(u.email)}"></label>
        <div class="admin-modal-actions">
          <button type="button" class="btn ghost" data-cancel>Cancel</button>
          <button type="button" class="btn danger" id="admin-del-go" disabled>Delete everything</button>
        </div>
        <p class="admin-error" id="admin-del-error" role="alert"></p>
      </div>`;
    document.body.appendChild(box);
    const input = $("#admin-del-confirm", box), go = $("#admin-del-go", box);
    const close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    input.addEventListener("input", () => { go.disabled = input.value.trim().toLowerCase() !== String(u.email || "").toLowerCase() || !u.email; });
    $("[data-cancel]", box).addEventListener("click", close);
    box.addEventListener("click", (e) => { if (e.target === box) close(); });
    go.addEventListener("click", async () => {
      go.disabled = true;
      go.textContent = "Deleting…";
      try {
        const n = await deleteAccountData(u.uid);
        close();
        S.users = S.users.filter((x) => x.uid !== u.uid);
        S.current = null;
        renderList();
        toast(`Deleted ${u.email}'s data (${n} rows and their account record).`);
      } catch (e) {
        $("#admin-del-error", box).textContent = friendly(e) + " Some rows may already be gone; you can try again.";
        go.textContent = "Delete everything";
        go.disabled = false;
      }
    });
    input.focus();
  }
  async function deleteAccountData(uid) {
    if (S.me && uid === S.me.uid) throw new Error("own account");
    const { fsM, db } = S.fb;
    // Read again so rows added since the page opened are removed too
    const { docIds } = await readTables(uid);
    const refs = [];
    TABLES.forEach((t) => docIds[t].forEach((id) => refs.push(fsM.doc(db, "users", uid, t, id))));
    const rows = refs.length;
    refs.push(fsM.doc(db, "users", uid));            // the account record goes last
    for (let i = 0; i < refs.length; i += BATCH_MAX) {
      const batch = fsM.writeBatch(db);
      refs.slice(i, i + BATCH_MAX).forEach((r) => batch.delete(r));
      await batch.commit();
    }
    return rows;
  }

  /* ---------------- wiring ---------------- */
  document.addEventListener("DOMContentLoaded", () => {
    $("#admin-signin").addEventListener("click", signIn);
    $("#admin-signout").addEventListener("click", signOut);
    document.addEventListener("click", (e) => {
      const view = e.target.closest("[data-view]");
      if (view) { openUser(view.dataset.view); return; }
      if (e.target.closest("[data-back]")) { S.current = null; renderList(); return; }
      const row = e.target.closest(".admin-row");
      if (row && !e.target.closest("button, a")) openUser(row.dataset.uid);
    });
    if (!configured()) status("Firebase isn't set up yet (js/firebase-config.js).", true);
  });
  window.VaultAdmin = { _state: S };
})();
