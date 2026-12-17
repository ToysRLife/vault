/* Vault cloud: Google sign-in + Firebase (Firestore) storage.
 *
 * Nothing is kept in the browser:
 *  - your data lives only in Firestore, under users/{your uid}
 *  - Firestore's offline cache is off (memory only)
 *  - the sign-in itself is held in memory, so each visit starts with "Sign in"
 *
 * Firestore layout (a "table" is created the first time a row is saved in it):
 *   users/{uid}                       profile: email, name, settings, gold rate, Simple-mode history
 *   users/{uid}/{table}/{rowId}       one document per row: investments, loans, transactions, …
 *
 * Visitors who don't sign in can "Try with sample data": it stays in the page and is never saved.
 *
 * Setup: put your Firebase web config in js/firebase-config.js and publish firestore.rules (see README).
 * Uses app.js globals: appData, CSV_SCHEMAS, nextId, resetAppData, loadSeed, renderAll, toast,
 * isAppDataEmpty, setTheme, onVaultDataReady.
 */
(function () {
  "use strict";

  const FB_VERSION = "13.4.0";
  const FB_URL = (m) => "https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-" + m + ".js";
  const LEGACY_KEYS = ["finance_tracker_v1", "finance_tracker_seed_version", "vault_theme", "vault_mode"];
  const BATCH_MAX = 400;
  const S = {
    mode: "gate",          // gate | loading | cloud | demo
    user: null,            // { uid, email, name }
    prefs: {},             // { mode: "simple"|"detailed", theme: "dark"|"light" }
    createdAt: null,
    synced: null,          // last state known to be in Firestore
    timer: null, saving: false, again: false, retry: null,
    status: "idle",        // idle | saving | saved | error
    error: ""
  };
  let fbPromise = null;

  /* ---------------- Firebase ---------------- */
  const config = () => window.VAULT_FIREBASE_CONFIG || {};
  const configured = () => !!(config().apiKey && config().projectId);

  function loadFirebase() {
    if (fbPromise) return fbPromise;
    if (!configured()) return Promise.reject(Object.assign(new Error("Firebase isn't set up yet"), { code: "vault/not-configured" }));
    fbPromise = (async () => {
      const [appM, authM, fsM] = await Promise.all([import(FB_URL("app")), import(FB_URL("auth")), import(FB_URL("firestore"))]);
      const app = appM.initializeApp(config());
      // Sign-in lives in memory only: closing or reloading the tab signs you out.
      const auth = authM.initializeAuth(app, { persistence: authM.inMemoryPersistence, popupRedirectResolver: authM.browserPopupRedirectResolver });
      // No offline copy of your data in the browser.
      const db = fsM.initializeFirestore(app, { localCache: fsM.memoryLocalCache() });
      return { authM, fsM, auth, db };
    })();
    fbPromise.catch(() => { fbPromise = null; });
    return fbPromise;
  }

  function friendlyError(e) {
    const code = String((e && e.code) || (e && e.message) || e || "");
    if (/not-configured/.test(code)) return "Sign-in isn't set up yet. Add your Firebase settings to js/firebase-config.js (see the README).";
    if (/unauthorized-domain/.test(code)) return "This web address isn't allowed to sign in yet. In Firebase → Authentication → Settings → Authorized domains, add " + location.hostname + ".";
    if (/operation-not-supported|web-storage-unsupported/.test(code) || location.protocol === "file:") return "Sign-in needs Vault to be opened from a web address, e.g. http://localhost:8000 or your GitHub Pages site, not straight from the file.";
    if (/popup-blocked/.test(code)) return "Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.";
    if (/permission-denied|insufficient permissions/i.test(code)) return "Firebase refused access to your data. Make sure the rules in firestore.rules are published in the Firebase console.";
    if (/unavailable|network|failed to fetch|offline/i.test(code)) return "Couldn't reach Firebase. Check your internet connection and try again.";
    if (/failed to fetch dynamically imported module|importing a module script failed/i.test(code)) return "Couldn't load the sign-in library. Check your internet connection and try again.";
    return "Something went wrong (" + code + "). Please try again.";
  }

  /* ---------------- sign-in screen ---------------- */
  const $id = (id) => document.getElementById(id);
  function showGate(statusText, isError) {
    S.mode = S.mode === "loading" ? "loading" : "gate";
    document.body.classList.add("gate-open");
    document.body.classList.remove("demo-mode");
    const gate = $id("auth-gate");
    if (gate) gate.hidden = false;
    const btn = $id("gate-signin");
    if (btn) {
      btn.disabled = !configured() || S.mode === "loading";
      btn.textContent = S.mode === "loading" ? "Signing in…" : "Sign in with Google";
    }
    const demo = $id("gate-demo");
    if (demo) demo.hidden = false;
    const note = $id("gate-note");
    if (note) {
      note.textContent = !configured() ? "Sign-in isn't set up yet: add your Firebase settings to js/firebase-config.js (see the README). You can still try the sample data."
        : location.protocol === "file:" ? "To sign in, open Vault from a web address (e.g. http://localhost:8000 or your GitHub Pages site)."
        : "You'll sign in each time you open Vault. Nothing is kept in this browser. Sample data is never saved.";
    }
    setGateStatus(statusText || "", isError);
  }
  function setGateStatus(text, isError) {
    const el = $id("gate-status");
    if (!el) return;
    el.textContent = text || "";
    el.classList.toggle("is-error", !!isError);
  }
  function hideGate() {
    document.body.classList.remove("gate-open");
    const gate = $id("auth-gate");
    if (gate) gate.hidden = true;
    const extra = $id("gate-extra");
    if (extra) extra.innerHTML = "";
  }

  async function signIn() {
    if (!configured()) { showGate(friendlyError({ code: "vault/not-configured" }), true); return; }
    S.mode = "loading";
    showGate("Opening Google sign-in…");
    let fb;
    try {
      fb = await loadFirebase();
      const provider = new fb.authM.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const cred = await fb.authM.signInWithPopup(fb.auth, provider);
      await afterSignIn(cred.user);
    } catch (e) {
      const code = String((e && e.code) || "");
      S.mode = "gate";
      if (/popup-closed-by-user|cancelled-popup-request/.test(code)) { showGate(""); return; }
      if (/popup-blocked|operation-not-supported/.test(code) && fb && location.protocol !== "file:") {
        // Fallback for browsers that block pop-ups: a full-page redirect. The sign-in is kept only for
        // this tab (sessionStorage, cleared when the tab closes) and moved to memory right after.
        try {
          sessionStorage.setItem("vault_redirect", "1");
          await fb.authM.setPersistence(fb.auth, fb.authM.browserSessionPersistence);
          await fb.authM.signInWithRedirect(fb.auth, makeProvider());
          return;
        } catch (e2) { sessionStorage.removeItem("vault_redirect"); showGate(friendlyError(e2), true); return; }
      }
      showGate(friendlyError(e), true);
    }
    function makeProvider() { const p = new fb.authM.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" }); return p; }
  }

  async function resumeRedirect() {
    if (sessionStorage.getItem("vault_redirect") !== "1" || !configured()) return false;
    sessionStorage.removeItem("vault_redirect");
    S.mode = "loading";
    showGate("Finishing sign-in…");
    try {
      const fb = await loadFirebase();
      await fb.authM.setPersistence(fb.auth, fb.authM.browserSessionPersistence);
      const res = await fb.authM.getRedirectResult(fb.auth);
      if (!res || !res.user) { S.mode = "gate"; showGate(""); return true; }
      await fb.authM.setPersistence(fb.auth, fb.authM.inMemoryPersistence); // drop the tab copy
      await afterSignIn(res.user);
    } catch (e) { S.mode = "gate"; showGate(friendlyError(e), true); }
    return true;
  }

  /* ---------------- loading your data ---------------- */
  const tables = () => Object.keys(CSV_SCHEMAS);

  async function afterSignIn(u) {
    S.user = { uid: u.uid, email: u.email || "", name: u.displayName || u.email || "You" };
    S.mode = "loading";
    showGate("Loading your data…");
    const fb = await loadFirebase();
    const { fsM, db } = fb;
    const uid = S.user.uid;
    const profileRef = fsM.doc(db, "users", uid);
    const [profile, ...snaps] = await Promise.all([fsM.getDoc(profileRef), ...tables().map((t) => fsM.getDocs(fsM.collection(db, "users", uid, t)))]);
    resetAppData();
    tables().forEach((t, i) => {
      appData[t] = snaps[i].docs.map((d) => d.data())
        .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0) || String(a.id).localeCompare(String(b.id)));
    });
    const p = profile.exists() ? profile.data() : {};
    if (p.assumptions && typeof p.assumptions === "object") appData.assumptions = Object.assign({}, appData.assumptions, p.assumptions);
    appData.gold_rate = (p.gold_rate && typeof p.gold_rate === "object") ? p.gold_rate : {};
    appData.activity_log = Array.isArray(p.activity_log) ? p.activity_log : [];
    S.prefs = (p.prefs && typeof p.prefs === "object") ? p.prefs : {};
    S.createdAt = p.createdAt || fsM.serverTimestamp();
    S.synced = snapshotState();
    if (!profile.exists()) {
      // First sign-in: create the account record (tables are created as rows are saved).
      await fsM.setDoc(profileRef, profileDoc(fsM));
      S.synced = snapshotState();
    }
    const legacy = readLegacy();
    if (legacy) { offerMigration(legacy); return; }
    ready("cloud");
  }

  function ready(mode) {
    S.mode = mode;
    hideGate();
    document.body.classList.toggle("demo-mode", mode === "demo");
    const banner = $id("demo-banner");
    if (banner) banner.hidden = mode !== "demo";
    renderAccount();
    if (S.prefs.theme && typeof setTheme === "function" && document.body.getAttribute("data-theme") !== S.prefs.theme) setTheme(S.prefs.theme);
    if (typeof onVaultDataReady === "function") onVaultDataReady();
    const wantSimple = S.prefs.mode === "simple" || new URLSearchParams(location.search).has("simple");
    if (window.VaultSimple) {
      if (wantSimple) window.VaultSimple.enter(true);
      else if (document.body.classList.contains("simple-mode")) window.VaultSimple.exit(true);
    }
    if (window.VaultGold && window.VaultGold.start) window.VaultGold.start();
    if (window.VaultMarkets && window.VaultMarkets.start) window.VaultMarkets.start();
    setStatus(mode === "cloud" ? "saved" : "idle");
  }

  /* ---------------- data that was saved in this browser before ---------------- */
  function readLegacy() {
    try {
      const raw = localStorage.getItem("finance_tracker_v1");
      if (!raw) { clearLegacy(); return null; }
      const d = JSON.parse(raw);
      const rows = tables().reduce((n, t) => n + (Array.isArray(d[t]) ? d[t].length : 0), 0);
      if (!rows) { clearLegacy(); return null; }
      return d;
    } catch (e) { return null; }
  }
  function clearLegacy() { try { LEGACY_KEYS.forEach((k) => localStorage.removeItem(k)); } catch (e) { /* storage off */ } }
  function legacySummary(d) {
    const parts = [["investments", "investment", "investments"], ["transactions", "transaction", "transactions"], ["loans", "loan", "loans"],
      ["real_estate", "property", "properties"], ["projection_segments", "plan item", "plan items"]]
      .map(([k, one, many]) => (Array.isArray(d[k]) && d[k].length ? d[k].length + " " + (d[k].length === 1 ? one : many) : "")).filter(Boolean);
    return parts.join(", ") || "some data";
  }
  function offerMigration(legacy) {
    const accountHasData = !isAppDataEmpty();
    const extra = $id("gate-extra");
    setGateStatus("");
    const btn = $id("gate-signin");
    if (btn) { btn.disabled = true; btn.textContent = "Signed in as " + S.user.email; }
    const demo = $id("gate-demo");
    if (demo) demo.hidden = true;
    extra.innerHTML = accountHasData ? `
      <div class="gate-move">
        <h2>This browser still has old Vault data</h2>
        <p>Found ${escapeHtml(legacySummary(legacy))} saved in this browser from before. Your account already has data, so that's what Vault will use.</p>
        <button type="button" class="gate-google" id="gate-legacy-delete">Delete the old browser copy</button>
        <button type="button" class="gate-demo" id="gate-legacy-replace">Replace my account data with it</button>
      </div>` : `
      <div class="gate-move">
        <h2>Move your data into your account?</h2>
        <p>Found ${escapeHtml(legacySummary(legacy))} saved in this browser. Move it into your account so it's safe and on every device. The browser copy is then deleted.</p>
        <button type="button" class="gate-google" id="gate-legacy-move">Move it to my account</button>
        <button type="button" class="gate-demo" id="gate-legacy-fresh">Start fresh and delete it</button>
      </div>`;
    const move = async () => {
      setGateStatus("Moving your data…");
      extra.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      try {
        resetAppData();
        Object.keys(appData).forEach((k) => { if (legacy[k] !== undefined && legacy[k] !== null) appData[k] = legacy[k]; });
        if (typeof coerceNumeric === "function") tables().forEach((t) => coerceNumeric(t, appData[t] || []));
        try {
          const m = localStorage.getItem("vault_mode"), th = localStorage.getItem("vault_theme");
          if (m === "simple" || m === "detailed") S.prefs.mode = m;
          if (th === "dark" || th === "light") S.prefs.theme = th;
        } catch (e) { /* storage off */ }
        await flush(true);
        if (S.status === "error") throw new Error(S.error || "save failed");
        clearLegacy();
        ready("cloud");
        if (typeof toast === "function") toast("Your data is now in your account. The browser copy was deleted.");
      } catch (e) {
        setGateStatus(friendlyError(e) + " Your browser copy was kept.", true);
        extra.querySelectorAll("button").forEach((b) => { b.disabled = false; });
      }
    };
    const dropAndGo = () => { clearLegacy(); ready("cloud"); };
    const on = (id, fn) => { const b = $id(id); if (b) b.onclick = fn; };
    on("gate-legacy-move", move);
    on("gate-legacy-replace", () => {
      if (!confirm("Replace the data in your account with the old browser copy? Your account's current data will be deleted.")) return;
      move();
    });
    on("gate-legacy-fresh", () => { if (confirm("Delete the old data in this browser and start with an empty account?")) dropAndGo(); });
    on("gate-legacy-delete", dropAndGo);
  }

  /* ---------------- saving: only the rows that changed ---------------- */
  const clean = (o) => JSON.parse(JSON.stringify(o === undefined ? null : o));
  // Firestore refuses empty field names and names like __x__ (e.g. from a CSV with a trailing comma)
  function cleanRow(r) {
    const out = {};
    Object.keys(r || {}).forEach((k) => { if (k.trim() && !/^__.*__$/.test(k)) out[k] = r[k]; });
    return clean(out);
  }
  function ensureIds(t) {
    const rows = appData[t] || (appData[t] = []);
    const seen = new Set();
    let next = null;
    rows.forEach((r) => {
      let k = r && r.id !== undefined && r.id !== null ? String(r.id).trim() : "";
      if (!k || seen.has(k) || /[/]|^\.\.?$|^__.*__$/.test(k)) {
        if (next === null) next = nextId(rows);
        r.id = next++;
        k = String(r.id);
      }
      seen.add(k);
    });
  }
  function profileData() {
    return clean({
      assumptions: appData.assumptions || {},
      gold_rate: appData.gold_rate || {},
      activity_log: (appData.activity_log || []).slice(0, 50),
      prefs: S.prefs || {}
    });
  }
  function profileDoc(fsM) {
    return Object.assign(profileData(), {
      email: S.user.email, name: S.user.name, schema: 1,
      createdAt: S.createdAt || fsM.serverTimestamp(), updatedAt: fsM.serverTimestamp()
    });
  }
  function snapshotState() {
    const out = { tables: {}, profile: JSON.stringify(profileData()) };
    tables().forEach((t) => {
      ensureIds(t);
      const m = new Map();
      (appData[t] || []).forEach((r) => m.set(String(r.id), JSON.stringify(cleanRow(r))));
      out.tables[t] = m;
    });
    return out;
  }
  function pendingChanges() {
    if (!S.synced) return { ops: [], profile: false, now: null };
    const now = snapshotState();
    const ops = [];
    tables().forEach((t) => {
      const before = S.synced.tables[t] || new Map(), cur = now.tables[t];
      cur.forEach((json, id) => { if (before.get(id) !== json) ops.push({ kind: "set", t, id, json }); });
      before.forEach((_, id) => { if (!cur.has(id)) ops.push({ kind: "del", t, id }); });
    });
    return { ops, profile: now.profile !== S.synced.profile, now };
  }
  function schedule(delay) {
    if (S.mode !== "cloud" && S.mode !== "loading") return;
    if (!S.user) return;
    clearTimeout(S.timer);
    setStatus("saving");
    S.timer = setTimeout(() => { flush(false); }, delay === undefined ? 700 : delay);
  }
  async function flush(force) {
    clearTimeout(S.timer);
    if (!S.user || (!force && S.mode !== "cloud")) return;
    if (S.saving) { S.again = true; return; }
    const { ops, profile, now } = pendingChanges();
    if (!ops.length && !profile) { setStatus("saved"); return; }
    S.saving = true;
    setStatus("saving");
    try {
      const { fsM, db } = await loadFirebase();
      const uid = S.user.uid;
      const all = ops.slice();
      if (profile) all.push({ kind: "profile" });
      for (let i = 0; i < all.length; i += BATCH_MAX) {
        const batch = fsM.writeBatch(db);
        all.slice(i, i + BATCH_MAX).forEach((op) => {
          if (op.kind === "set") batch.set(fsM.doc(db, "users", uid, op.t, op.id), JSON.parse(op.json));
          else if (op.kind === "del") batch.delete(fsM.doc(db, "users", uid, op.t, op.id));
          else batch.set(fsM.doc(db, "users", uid), profileDoc(fsM));
        });
        await batch.commit();
      }
      S.synced = now;
      S.error = "";
      clearTimeout(S.retry);
      setStatus("saved");
    } catch (e) {
      console.error("Vault save failed:", e);
      S.error = friendlyError(e);
      setStatus("error");
      clearTimeout(S.retry);
      S.retry = setTimeout(() => flush(false), 8000);
    } finally {
      S.saving = false;
      if (S.again) { S.again = false; schedule(200); }
    }
  }

  /* ---------------- status, account, sign-out ---------------- */
  function setStatus(st) {
    S.status = st;
    if (typeof updateStorageInfo === "function") updateStorageInfo();
  }
  function statusText() {
    if (S.mode === "demo") return { short: "Sample data · not saved", long: "You're looking at sample data. Nothing is saved anywhere. Sign in to keep your own data." };
    if (S.mode !== "cloud") return { short: "Not signed in", long: "Not signed in." };
    const who = S.user.email;
    if (S.status === "saving") return { short: "Saving…", long: "Saving to your account (" + who + ")…" };
    if (S.status === "error") return { short: "Not saved · retrying", long: "Couldn't save the latest changes: " + S.error + " Retrying…" };
    return { short: "Saved to your account", long: "Signed in as " + who + ". Everything is saved in your Firebase account; nothing is kept in this browser." };
  }
  function renderAccount() {
    const chip = $id("account-chip");
    if (chip) {
      chip.innerHTML = S.mode === "cloud"
        ? `<div class="account-email" title="${escapeHtml(S.user.email)}">${escapeHtml(S.user.email)}</div><button type="button" class="account-btn" id="btn-signout">Sign out</button>`
        : S.mode === "demo" ? `<div class="account-email">Sample data</div><button type="button" class="account-btn" id="btn-demo-signin2">Sign in</button>` : "";
      const so = $id("btn-signout"); if (so) so.onclick = signOut;
      const si = $id("btn-demo-signin2"); if (si) si.onclick = leaveDemo;
    }
    const card = $id("account-card-body");
    if (card) {
      card.innerHTML = S.mode === "cloud"
        ? `<p>Signed in as <b>${escapeHtml(S.user.email)}</b>. Your data is saved in your Firebase account, one table per kind of data. Nothing is kept in this browser, so you'll sign in again next visit.</p><button type="button" class="btn ghost" id="btn-signout-2">Sign out</button>${isOwner() ? ` <a class="btn ghost" id="btn-admin" href="admin/">Open admin page</a>` : ""}`
        : `<p>You're trying Vault with sample data. Nothing is saved.</p><button type="button" class="btn primary" id="btn-demo-signin3">Sign in with Google</button>`;
      const so2 = $id("btn-signout-2"); if (so2) so2.onclick = signOut;
      const si3 = $id("btn-demo-signin3"); if (si3) si3.onclick = leaveDemo;
    }
  }
  // Vault's owner (VAULT_ADMIN_EMAIL) gets a link to the admin page
  const isOwner = () => !!(S.user && window.VAULT_ADMIN_EMAIL && String(S.user.email).toLowerCase() === String(window.VAULT_ADMIN_EMAIL).toLowerCase());
  function accountHtml() {
    if (S.mode === "cloud") return `<p class="s-muted s-account">Signed in as ${escapeHtml(S.user.email)} · <button type="button" class="s-link" data-act="signout">Sign out</button></p>`;
    if (S.mode === "demo") return `<p class="s-muted s-account">Sample data, not saved · <button type="button" class="s-link" data-act="signin">Sign in</button></p>`;
    return "";
  }
  function wipeMemory() {
    resetAppData();
    S.synced = null; S.prefs = {}; S.createdAt = null;
    if (window.VaultSimple && document.body.classList.contains("simple-mode")) window.VaultSimple.exit(true);
    try { renderAll(); } catch (e) { /* app hidden behind the gate */ }
  }
  async function signOut() {
    if (S.mode === "cloud") {
      await flush(false);
      if (S.status === "error" && !confirm("Your latest changes couldn't be saved. Sign out anyway and lose them?")) return;
      try { const fb = await loadFirebase(); await fb.authM.signOut(fb.auth); } catch (e) { /* signed out locally anyway */ }
    }
    S.user = null;
    S.mode = "gate";
    wipeMemory();
    renderAccount();
    showGate("You're signed out.");
  }
  function startDemo() {
    S.user = null; S.synced = null; S.prefs = {};
    resetAppData();
    S.mode = "demo";
    ready("demo");
    Promise.resolve(loadSeed()).then(() => { renderAccount(); });
  }
  function leaveDemo() {
    S.mode = "gate";
    wipeMemory();
    showGate("");
    signIn();
  }
  function setPref(key, value) {
    if (S.prefs[key] === value) return;
    S.prefs[key] = value;
    schedule();
  }

  window.addEventListener("beforeunload", (e) => {
    if (S.mode === "cloud" && (S.status === "saving" || S.status === "error" || S.saving)) { e.preventDefault(); e.returnValue = ""; }
  });

  /* ---------------- start ---------------- */
  function start() {
    const si = $id("gate-signin"); if (si) si.onclick = signIn;
    const dm = $id("gate-demo"); if (dm) dm.onclick = startDemo;
    const ds = $id("demo-signin"); if (ds) ds.onclick = leaveDemo;
    showGate("");
    if (configured() && location.protocol !== "file:") loadFirebase().catch(() => { /* reported on click */ });
    resumeRedirect();
  }

  window.VaultCloud = {
    start, signIn, signOut, startDemo, leaveDemo, schedule, flush, setPref, statusText, accountHtml,
    mode: () => S.mode, user: () => S.user, prefs: () => S.prefs, configured,
    _state: S
  };
})();
