// Points en famille — logique du site.
// Toutes les données passent par Supabase ; la base refuse tout accès aux données d'une autre famille.
(function () {
  "use strict";

  // ───────── Outils ─────────
  const L = window.I18N, t = L.t, shown = L.shown;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const show = (el, on) => { if (typeof el === "string") el = $(el); if (el) el.hidden = !on; };
  // La CSP refuse les attributs style écrits dans le HTML. Les cartes notent donc leur style (couleur du personnage…)
  // dans data-style, et on l'applique ici par JavaScript dès qu'elles arrivent dans la page, avant l'affichage.
  const applyStyles = root => {
    const els = root.matches("[data-style]") ? [root, ...root.querySelectorAll("[data-style]")] : root.querySelectorAll("[data-style]");
    els.forEach(el => { el.style.cssText = el.dataset.style; el.removeAttribute("data-style"); });
  };
  new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) applyStyles(n); })))
    .observe(document.documentElement, { childList: true, subtree: true });
  const msg = (sel, text) => { const el = $(sel); if (!el) return; el.textContent = text || ""; el.hidden = !text; };
  function toast(text) { const t = $("#toast"); t.textContent = text; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2600); }
  const pad = n => String(n).padStart(2, "0");
  const dayKey = ms => { const d = new Date(ms == null ? Date.now() : ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  const shortDate = d => { try { return new Date(d).toLocaleDateString(L.locale, { day: "numeric", month: "short" }); } catch { return dayKey(d); } };
  const monday = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* sans effet */ } } };
  const reduceMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
  const OOPS = t("Oups, ce n'est pas enregistré. Vérifie la connexion et réessaie.");

  // Par défaut, un enfant peut gagner au maximum 8 € par semaine s'il fait toutes ses missions.
  const DEFAULT_WEEKLY_BUDGET = 8;
  const DEFAULT_SETTINGS = {
    routines: {
      matin: { label: "Missions du matin", icon: "🌅", points: 2, items: ["M'habiller", "Faire mes tartines", "Débarrasser", "Me brosser les dents", "Prendre mon cartable"] },
      soir: { label: "Missions du soir", icon: "🌙", points: 3, items: ["Prendre ma douche", "Mettre mon pyjama", "Me brosser les dents", "Ranger mes affaires", "Préparer mes habits pour demain"] }
    },
    tasks: [{ label: "Chambre rangée", icon: "🧸", points: 2 }, { label: "Devoirs tout seul", icon: "✏️", points: 3 }]
  };
  const REWARD_ICONS = ["🎁", "🖍️", "📘", "📕", "🧸", "🍫", "🍦", "🎮", "📺", "🎨", "⚽", "🎬", "🍕", "🛝", "⭐", "🎟️"];
  const TASK_ICONS = ["🧸", "✏️", "🚿", "🧹", "🍽️", "🐶", "🌱", "📚", "🎹", "🚲", "🛏️", "🧺", "⭐"];
  const MONTHS = L.months, DAYN = L.days;

  // ───────── Connexion à Supabase ─────────
  const CFG = window.POINTS_CONFIG || {};
  if (!window.supabase || !CFG.supabaseUrl || /VOTRE-PROJET/.test(CFG.supabaseUrl) || /VOTRE-CLE/.test(CFG.supabaseAnonKey || "")) {
    msg("#status", t("Le site n'est pas encore relié à sa base de données. Il faut remplir le fichier config.js."));
    return;
  }
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  // Bouton de don (facultatif, dans l'administration et en haut à droite de « Mes points ») : un simple lien vers une page Ko-fi,
  // sans script extérieur. Toute autre adresse est ignorée et le bouton reste caché.
  const kofiBrut = typeof CFG.kofi === "string" ? CFG.kofi.trim() : "";
  const kofi = /^https:\/\/ko-fi\.com\/[A-Za-z0-9_]{1,64}\/?$/.test(kofiBrut) ? kofiBrut : "";
  if (kofi) {
    $("#don-link").href = kofi; $("#don-pill").href = kofi;
    show("#don-card", true);
  }

  // ───────── Mesure d'audience (GoatCounter, sans cookie) ─────────
  // On compte les pages vues avec une simple image, sans script extérieur. Seul le nom de la page part
  // (« /mes-points », « /catalogue »…) : jamais un prénom, une famille, une adresse e-mail ni l'adresse
  // complète de la page (elle peut contenir un jeton de connexion après un lien reçu par e-mail).
  const gcBrut = typeof CFG.goatcounter === "string" ? CFG.goatcounter.trim() : "";
  // Rien n'est compté sur un ordinateur de développement (localhost).
  const goatcounter = /^https:\/\/[a-z0-9-]{1,63}\.goatcounter\.com\/count$/.test(gcBrut) && location.hostname !== "localhost" ? gcBrut : "";
  const PAGES = { auth: "connexion", recover: "mot-de-passe", onboard: "nouvelle-famille", super: "super-admin", stats: "statistiques",
    points: "mes-points", oubli: "jours-oublies", shop: "catalogue", weeks: "semaines", admin: "administration" };
  let pageComptee = "", premierePage = true;
  function compter(nom) {
    const page = "/" + (PAGES[nom] || "autre");
    if (!goatcounter || page === pageComptee) return;
    pageComptee = page;
    const q = new URLSearchParams({ p: page, s: String(window.screen.width), rnd: Date.now().toString(36) });
    // D'où vient le visiteur : seulement le site d'origine, jamais l'adresse complète.
    if (premierePage && document.referrer && !document.referrer.startsWith(location.origin)) q.set("r", new URL(document.referrer).origin);
    premierePage = false;
    new Image().src = `${goatcounter}?${q}`;
  }

  // ───────── État ─────────
  const S = {
    user: null, memberships: [], family: null, role: "member",
    children: [], rewards: [], events: [], checks: new Set(), checksDay: "", oubli: false, day: "", dayFrom: "",
    channel: null, confirmKey: null, confirmTimer: null, busy: false,
    yearShown: new Date().getFullYear(), editingKid: null, pickedChar: "pirate", adminFilled: false, resetArmed: false
  };
  // Les réglages viennent de la base (jsonb libre) : on force les types pour qu'aucune
  // valeur inattendue n'arrive dans le HTML (nombres pour les points, texte pour le reste).
  // Poids d'une mission, de 1 à 10. Les anciennes familles avaient des points : ils servent de poids.
  const wgt = (o, d) => { const n = Math.round(Number(o && (o.weight !== undefined ? o.weight : o.points))); return n >= 1 ? Math.min(n, 10) : d; };
  // Chaque enfant peut gagner environ 100 points par semaine en faisant toutes ses missions.
  const POINTS_PER_WEEK = 100;
  const txt = (v, d) => (typeof v === "string" && v.trim() ? v.slice(0, 80) : d);
  const routine = (r, d) => ({
    label: txt(r && r.label, d.label), icon: txt(r && r.icon, d.icon), weight: wgt(r, d.points),
    items: Array.isArray(r && r.items) ? r.items.filter(i => typeof i === "string").map(i => i.slice(0, 80)) : d.items
  });
  const settings = () => {
    const s = (S.family && S.family.settings) || {};
    const r = s.routines || {}, D = DEFAULT_SETTINGS;
    const routines = { matin: routine(r.matin, D.routines.matin), soir: routine(r.soir, D.routines.soir) };
    const tasks = (Array.isArray(s.tasks) ? s.tasks : D.tasks).filter(t => t && typeof t === "object")
      .map(t => ({ label: txt(t.label, "?"), icon: txt(t.icon, "⭐"), weight: wgt(t, 1) }));
    // Les parents donnent un poids à chaque mission ; le site répartit les 100 points de la semaine selon ces poids.
    // Chaque mission se fait une fois par jour, donc 7 fois par semaine. Les points restent entiers (au moins 1).
    const all = [routines.matin, routines.soir, ...tasks], sumW = all.reduce((a, m) => a + m.weight, 0);
    all.forEach(m => { m.points = Math.max(1, Math.round(POINTS_PER_WEEK / 7 * m.weight / sumW)); });
    const maxWeek = 7 * all.reduce((a, m) => a + m.points, 0);
    const oldMax = 7 * sumW; // ancien calcul, quand le poids était le nombre de points
    const okNum = (v, max) => typeof v === "number" && v >= 0 && v <= max;
    // Ancien réglage (valeur d'un point) : on le convertit en budget pour ne rien changer aux familles existantes.
    const weeklyBudget = okNum(s.weeklyBudget, 1000) ? s.weeklyBudget
      : okNum(s.euroPerPoint, 100) ? Math.round(s.euroPerPoint * oldMax * 100) / 100 : DEFAULT_WEEKLY_BUDGET;
    return { routines, tasks, maxWeek, weeklyBudget, euroPerPoint: maxWeek > 0 ? weeklyBudget / maxWeek : 0 };
  };
  const isAdmin = () => S.role === "admin";
  // Adresse e-mail plausible : un seul @, rien d'espacé, et un point dans le nom de domaine (ni au début ni à la fin).
  const isEmail = e => { const [user, dom, extra] = e.split("@"); return !!user && !!dom && extra === undefined && !/\s/.test(e) && dom.indexOf(".") > 0 && !dom.endsWith("."); };
  // Valeur d'une récompense en points : son prix en euros ÷ la valeur d'un point (budget de la semaine ÷ points possibles).
  // Elle suit donc le budget et les missions. Sans prix en euros (base pas encore à jour), on garde ses points enregistrés.
  const pointsFor = eur => { const rate = settings().euroPerPoint; return rate > 0 && eur > 0 ? Math.max(1, Math.round(eur / rate)) : 0; };
  const costOf = r => (Number(r.price_eur) > 0 && pointsFor(Number(r.price_eur))) || r.cost;
  // Récompenses de la moins chère à la plus chère, avec les points du moment (ils suivent le budget et les missions)
  const byCost = () => [...S.rewards].sort((a, b) => costOf(a) - costOf(b) || String(a.created_at).localeCompare(String(b.created_at)));
  const kidById = id => S.children.find(k => k.id === id);
  const charOf = kid => L.char(window.characterById(kid && kid.character));
  const total = kidId => S.events.reduce((a, e) => a + (e.child_id === kidId ? e.points : 0), 0);
  const kidStyle = kid => `--c:${charOf(kid).color}`;

  // ───────── Écrans ─────────
  function screen(name) {
    ["auth", "recover", "onboard", "app", "super", "stats"].forEach(n => show("#" + n, n === name));
    if (name !== "app") compter(name); // dans l'application, showView() compte l'onglet ouvert
    show("#who", !!S.user && name !== "auth");
    S.screen = name; showTopLogout();
  }
  // Les boutons du compte sont dans l'onglet Administration ; sans cet onglet, on garde « Se déconnecter » en haut.
  function showTopLogout() {
    show("#logout-top", !!S.user && S.screen !== "auth" && !(S.screen === "app" && S.family && isAdmin()));
    // Un simple membre n'a pas l'onglet Administration : il peut quitter la famille depuis le haut de la page.
    show("#leave-top", S.screen === "app" && !!S.family && !isAdmin() && !S.visiting);
  }

  // ───────── Comptes ─────────
  let authMode = "login";
  function setAuthMode(m) {
    authMode = m;
    $("#tab-login").setAttribute("aria-selected", m === "login");
    $("#tab-signup").setAttribute("aria-selected", m === "signup");
    $("#auth-submit").textContent = t(m === "login" ? "Se connecter" : "Créer mon compte");
    $("#auth-password").autocomplete = m === "login" ? "current-password" : "new-password";
    show("#auth-hint", m === "signup"); show("#auth-forgot", m === "login");
    msg("#auth-err"); msg("#auth-ok");
  }
  $("#tab-login").addEventListener("click", () => setAuthMode("login"));
  $("#tab-signup").addEventListener("click", () => setAuthMode("signup"));
  const backUrl = () => location.origin + location.pathname;

  $("#auth-form").addEventListener("submit", async e => {
    e.preventDefault(); msg("#auth-err"); msg("#auth-ok");
    const email = $("#auth-email").value.trim(), password = $("#auth-password").value;
    if (!isEmail(email)) return msg("#auth-err", t("Écris une adresse e-mail valide."));
    if (password.length < 8) return msg("#auth-err", t("Le mot de passe doit avoir au moins 8 caractères."));
    const btn = $("#auth-submit"); btn.disabled = true;
    try {
      if (authMode === "login") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) msg("#auth-err", /confirm/i.test(error.message) ? t("Ton adresse n'est pas encore confirmée. Ouvre l'e-mail reçu et clique sur le lien.") : t("E-mail ou mot de passe incorrect."));
      } else {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: backUrl() } });
        if (error) msg("#auth-err", /registered|exists/i.test(error.message) ? t("Un compte existe déjà avec cette adresse. Connecte-toi.") : t("Le compte n'a pas pu être créé : {msg}", { msg: error.message }));
        else if (!data.session) { msg("#auth-ok", t("Compte créé ! Ouvre l'e-mail que tu viens de recevoir et clique sur le lien pour le confirmer, puis connecte-toi.")); setAuthMode("login"); msg("#auth-ok", t("Compte créé ! Ouvre l'e-mail que tu viens de recevoir et clique sur le lien pour le confirmer, puis connecte-toi.")); }
      }
    } catch { msg("#auth-err", t("Pas de connexion au serveur. Réessaie dans un instant.")); }
    btn.disabled = false;
  });
  $("#auth-forgot").addEventListener("click", async () => {
    msg("#auth-err"); msg("#auth-ok");
    const email = $("#auth-email").value.trim();
    if (!isEmail(email)) return msg("#auth-err", t("Écris d'abord ton adresse e-mail, puis clique sur « Mot de passe oublié ? »."));
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: backUrl() });
    if (error) msg("#auth-err", t("L'e-mail n'a pas pu être envoyé. Réessaie plus tard."));
    else msg("#auth-ok", t("Si un compte existe avec cette adresse, un e-mail pour changer le mot de passe vient d'être envoyé."));
  });
  $("#recover-form").addEventListener("submit", async e => {
    e.preventDefault();
    const password = $("#recover-password").value;
    if (password.length < 8) return msg("#recover-err", t("Au moins 8 caractères."));
    const { error } = await sb.auth.updateUser({ password });
    if (error) return msg("#recover-err", t("Le mot de passe n'a pas pu être changé : {msg}", { msg: error.message }));
    toast(t("Mot de passe changé ✓")); S.recovering = false;
    const { data } = await sb.auth.getSession(); void handleSession(data.session, true);
  });
  $("#logout").addEventListener("click", async () => { await sb.auth.signOut(); });
  $("#logout-top").addEventListener("click", async () => { await sb.auth.signOut(); });

  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") { S.recovering = true; S.user = session && session.user; screen("recover"); return; }
    if (S.recovering) return;
    setTimeout(() => handleSession(session), 0);
  });

  async function handleSession(session, force) {
    const uid = session && session.user && session.user.id;
    if (!uid) {
      stopRealtime();
      Object.assign(S, { superAdmin: false, visiting: false, user: null, family: null, memberships: [], children: [], rewards: [], events: [], checks: new Set() });
      msg("#status"); screen("auth"); setAuthMode(authMode); return;
    }
    if (!force && S.user && S.user.id === uid) return;
    S.user = session.user;
    $("#who-email").textContent = S.user.email || "";
    // Le rôle super admin est donné dans la base (table super_admins), jamais par le site.
    const sup = await sb.rpc("is_super_admin");
    S.superAdmin = !sup.error && sup.data === true;
    show("#super-btn", S.superAdmin);
    show("#stats-btn", S.superAdmin);
    await loadFamilies();
  }

  // ───────── Familles ─────────
  async function loadFamilies(preferId) {
    msg("#status", t("Chargement…"));
    const { data, error } = await sb.from("family_members").select("family_id, role, families(id, name, invite_code, settings)").eq("user_id", S.user.id);
    if (error) { msg("#status", t("Impossible de lire tes familles. Recharge la page.")); return; }
    S.memberships = (data || []).filter(m => m.families);
    msg("#status");
    if (!S.memberships.length) { stopRealtime(); S.family = null; screen("onboard"); return; }
    const sel = $("#family-switch");
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    sel.innerHTML = S.memberships.map(m => `<option value="${m.family_id}">${esc(m.families.name)}</option>`).join("");
    show(sel, S.memberships.length > 1);
    const saved = preferId || store.get("points-family");
    const m = S.memberships.find(x => x.family_id === saved) || S.memberships[0];
    await openFamily(m.family_id);
  }
  $("#family-switch").addEventListener("change", e => openFamily(e.target.value));

  async function openFamily(fid) {
    const m = S.memberships.find(x => x.family_id === fid); if (!m) return;
    store.set("points-family", fid);
    $("#family-switch").value = fid;
    await enterFamily(m.families, m.role, false);
  }
  async function enterFamily(fam, role, visiting) {
    S.family = fam; S.role = role; S.visiting = visiting; S.adminFilled = false; S.editingKid = null; S.day = "";
    $("#title").textContent = S.family.name;
    $("#visit-text").textContent = visiting ? t("🛡️ Mode super admin : tu es dans la famille « {name} ».", { name: fam.name }) : "";
    show("#visit", visiting);
    show("#family-out", !visiting); // le super admin en visite ne quitte ni ne supprime la famille des autres
    await loadAll();
    startRealtime();
    screen("app"); render(); showView();
  }

  // ───────── Mode salon : écran toujours allumé ─────────
  // Pour une tablette posée dans le salon : l'écran ne se met pas en veille et,
  // après 3 minutes sans toucher, on revient sur « Mes points ».
  const salon = { lock: null, idle: null };
  const salonOn = () => document.body.classList.contains("salon");
  async function keepAwake() {
    if (!salonOn() || salon.lock || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    try { salon.lock = await navigator.wakeLock.request("screen"); salon.lock.addEventListener("release", () => (salon.lock = null)); }
    catch { /* refusé par le navigateur (batterie faible…) : on réessaiera */ }
  }
  function armIdle() {
    clearTimeout(salon.idle);
    if (!salonOn()) return;
    salon.idle = setTimeout(() => {
      const v = VIEWS[location.hash] || "points";
      if (!$("#app").hidden && v !== "points" && v !== "admin") location.hash = "#points";
    }, 3 * 60 * 1000);
  }
  function setSalon(on, byClick) {
    document.body.classList.toggle("salon", on);
    $("#salon-btn").setAttribute("aria-pressed", String(on));
    $("#salon-btn").textContent = t(on ? "📺 Quitter le mode salon" : "📺 Mode salon");
    store.set("points-salon", on ? "1" : "");
    if (on) {
      void keepAwake(); armIdle();
      if (byClick && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
      if (byClick) toast("wakeLock" in navigator ? t("Mode salon : l'écran reste allumé 📺") : t("Ce navigateur ne peut pas garder l'écran allumé : mets la mise en veille de la tablette sur « Jamais »."));
    } else {
      clearTimeout(salon.idle);
      if (salon.lock) salon.lock.release().catch(() => {});
      salon.lock = null;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  }
  $("#salon-btn").addEventListener("click", () => setSalon(!salonOn(), true));
  ["pointerdown", "keydown"].forEach(t => document.addEventListener(t, () => { if (salonOn()) { armIdle(); void keepAwake(); } }, { passive: true }));
  document.addEventListener("visibilitychange", keepAwake);
  if (store.get("points-salon") === "1") setSalon(true, false);

  // ───────── Super admin ─────────
  async function openSuper() {
    if (!S.superAdmin) return;
    screen("super"); msg("#super-err");
    const { data, error } = await sb.rpc("all_families");
    if (error) { $("#super-list").textContent = ""; return msg("#super-err", t("Impossible de lire la liste des familles.")); }
    const rows = (data || []).map(f => `<tr><td>${esc(f.name)}</td><td>${Number(f.adults)}</td><td>${Number(f.kids)}</td><td>${Number(f.events)}</td>
      <td>${f.last_event ? shortDate(Date.parse(f.last_event)) : "—"}</td><td><button type="button" class="btn small" data-visit="${esc(f.id)}">${t("Ouvrir")}</button></td></tr>`).join("");
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#super-list").innerHTML = `<thead><tr><th>${t("Famille")}</th><th>${t("Adultes")}</th><th>${t("Enfants")}</th><th>${t("Points notés")}</th><th>${t("Dernière activité")}</th><th></th></tr></thead>
      <tbody>${rows || `<tr><td colspan="6">${t("Aucune famille pour l'instant.")}</td></tr>`}</tbody>`;
  }
  async function visitFamily(fid) {
    const mine = S.memberships.find(x => x.family_id === fid);
    if (mine) return openFamily(fid);
    const { data, error } = await sb.from("families").select("id, name, invite_code, settings").eq("id", fid).single();
    if (error || !data) return msg("#super-err", t("Cette famille n'a pas pu être ouverte."));
    await enterFamily(data, "admin", true);
  }
  $("#super-btn").addEventListener("click", openSuper);
  $("#super-list").addEventListener("click", e => { const b = e.target.closest("[data-visit]"); if (b) void visitFamily(b.dataset.visit); });
  $("#super-close").addEventListener("click", () => (S.family ? screen("app") : loadFamilies()));
  $("#visit-leave").addEventListener("click", () => loadFamilies());

  // ───────── Statistiques du site (super admin) ─────────
  // Calculées par la base (fonction usage_stats, refusée à tout autre compte) : seulement des totaux,
  // aucun nom ni aucune donnée d'une famille.
  async function openStats() {
    if (!S.superAdmin) return;
    screen("stats"); msg("#stats-err");
    $("#stats-tiles").textContent = ""; $("#stats-days").textContent = "";
    const { data, error } = await sb.rpc("usage_stats");
    if (error || !data) return msg("#stats-err", t("Impossible de lire les statistiques. As-tu lancé supabase/statistiques.sql ?"));
    const n = x => Number(x) || 0;
    const tuiles = [
      [n(data.comptes), t("comptes créés")],
      [n(data.familles), t("familles inscrites")],
      [n(data.familles_enfant), t("familles avec au moins un enfant")],
      [n(data.familles_actives), t("familles qui ont donné des points cette semaine")]
    ];
    // eslint-disable-next-line no-unsanitized/property -- relu : nombres et textes du site seulement
    $("#stats-tiles").innerHTML = tuiles.map(([v, l]) => `<div class="stat-tile"><b>${v}</b><span>${l}</span></div>`).join("");
    const jours = (Array.isArray(data.jours) ? data.jours : []).filter(j => n(j.comptes) || n(j.familles));
    const fmt = new Intl.DateTimeFormat(L.locale, { weekday: "short", day: "numeric", month: "short" });
    const lignes = jours.map(j => `<tr><td>${esc(fmt.format(new Date(String(j.jour) + "T12:00:00")))}</td><td>${n(j.comptes)}</td><td>${n(j.familles)}</td></tr>`).join("");
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou textes du site
    $("#stats-days").innerHTML = `<thead><tr><th>${t("Jour")}</th><th>${t("Comptes")}</th><th>${t("Familles")}</th></tr></thead>
      <tbody>${lignes || `<tr><td colspan="3">${t("Aucune inscription ces 30 derniers jours.")}</td></tr>`}</tbody>`;
  }
  $("#stats-btn").addEventListener("click", openStats);
  $("#stats-close").addEventListener("click", () => (S.family ? screen("app") : loadFamilies()));

  $("#create-form").addEventListener("submit", async e => {
    e.preventDefault(); msg("#create-err");
    const name = $("#create-name").value.trim();
    if (!name) return msg("#create-err", t("Donne un nom à ta famille."));
    const { data, error } = await sb.rpc("create_family", { fname: name.slice(0, 60) });
    if (error) return msg("#create-err", t("La famille n'a pas pu être créée. Réessaie."));
    toast(t("Famille créée ! Ajoute maintenant les enfants."));
    store.set(guideKey(data), "montre"); // nouvelle famille : le guide de démarrage s'affiche
    await loadFamilies(data);
    location.hash = "#points"; showView();
    focusAddKid();
  });
  $("#join-form").addEventListener("submit", async e => {
    e.preventDefault(); msg("#join-err");
    const code = $("#join-code").value.trim().toUpperCase();
    if (code.length < 6) return msg("#join-err", t("Le code a 8 lettres et chiffres."));
    const { data, error } = await sb.rpc("join_family", { code });
    if (error) return msg("#join-err", /bad_code/.test(error.message) ? t("Ce code n'existe pas. Vérifie-le avec le parent qui te l'a donné.") : t("Impossible de rejoindre la famille. Réessaie."));
    toast(t("Bienvenue dans la famille !"));
    await loadFamilies(data);
  });

  // ───────── Chargement des données ─────────
  async function fetchEvents() {
    const fid = S.family.id, all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("events").select("id, child_id, points, label, created_at").eq("family_id", fid).order("created_at").range(from, from + 999);
      if (error) throw error;
      all.push(...data);
      if (data.length < 1000) break;
    }
    S.events = all.map(e => Object.assign(e, { at: Date.parse(e.created_at) }));
  }
  async function fetchChildren() {
    const { data, error } = await sb.from("children").select("*").eq("family_id", S.family.id).order("position").order("created_at");
    if (error) throw error; S.children = data;
  }
  // Une semaine finie (avant lundi) est fermée : ses points ne changent plus (voir semaines-terminees.sql).
  const weekClosed = ms => ms < monday(Date.now()).getTime();
  async function fetchRewards() {
    const { data, error } = await sb.from("rewards").select("*").eq("family_id", S.family.id).order("created_at");
    if (error) throw error;
    // Récompenses créées avant les prix en euros : on note une fois leur prix avec la valeur actuelle du point.
    const rate = settings().euroPerPoint, old = data.filter(r => "price_eur" in r && r.price_eur == null);
    if (isAdmin() && !S.visiting && rate > 0 && old.length) {
      await Promise.all(old.map(r => {
        r.price_eur = Math.min(1000, Math.max(0.01, Math.round(r.cost * rate * 100) / 100));
        return sb.from("rewards").update({ price_eur: r.price_eur }).eq("id", r.id);
      }));
    }
    S.rewards = data;
  }
  async function fetchChecks() {
    const day = activeDay();
    const { data, error } = await sb.from("checks").select("child_id, item").eq("family_id", S.family.id).eq("day", day);
    if (error) throw error;
    if (day !== activeDay()) return; // un autre jour a été choisi entre-temps
    S.checksDay = day; S.checks = new Set(data.map(c => c.child_id + "|" + c.item));
  }
  async function fetchFamily() {
    const { data, error } = await sb.from("families").select("id, name, invite_code, settings").eq("id", S.family.id).single();
    if (error) throw error; Object.assign(S.family, data); $("#title").textContent = S.family.name;
  }
  async function loadAll() {
    msg("#status", t("Chargement des points…"));
    try { await Promise.all([fetchChildren(), fetchRewards(), fetchEvents(), fetchChecks()]); msg("#status"); }
    catch { msg("#status", t("Impossible de lire les points pour l'instant. Recharge la page.")); }
  }
  const FETCHERS = { events: fetchEvents, checks: fetchChecks, children: fetchChildren, rewards: fetchRewards, families: fetchFamily };
  const pending = new Set(); let reloadTimer = null;
  function reload(...tables) {
    tables.forEach(t => pending.add(t));
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async () => {
      if (!S.family) return;
      const list = [...pending]; pending.clear();
      try { await Promise.all(list.map(t => FETCHERS[t]())); } catch { /* sans effet */ }
      render();
    }, 250);
  }
  function startRealtime() {
    stopRealtime();
    const fid = S.family.id, ch = sb.channel("famille-" + fid);
    ["events", "checks", "children", "rewards"].forEach(t =>
      ch.on("postgres_changes", { event: "*", schema: "public", table: t, filter: "family_id=eq." + fid }, () => reload(t)));
    ch.on("postgres_changes", { event: "UPDATE", schema: "public", table: "families", filter: "id=eq." + fid }, () => reload("families"));
    ch.subscribe();
    S.channel = ch;
  }
  function stopRealtime() { if (S.channel) { sb.removeChannel(S.channel); S.channel = null; } }
  // Les suppressions faites sur un autre appareil n'arrivent pas toujours en direct : on relit régulièrement.
  setInterval(() => { if (S.family && document.visibilityState === "visible") reload("events", "checks"); }, 60000);
  document.addEventListener("visibilitychange", () => { if (S.family && document.visibilityState === "visible") reload("events", "checks", "children", "rewards", "families"); });

  // ───────── Onglet « Jours oubliés » ─────────
  // Les mêmes cartes que « Mes points », mais pour un jour déjà passé de la semaine en cours (hier au départ).
  // « Mes points », lui, montre toujours aujourd'hui.
  const hasPast = () => dayKey(monday(Date.now())) !== dayKey(); // le lundi, la semaine n'a pas encore de jour passé
  function activeDay() {
    const today = dayKey();
    if (!S.oubli || !hasPast()) return today;
    if (S.dayFrom !== today) S.day = ""; // choix d'un autre jour : on repart d'hier
    return S.day || dayKey(addDays(new Date(), -1));
  }
  const pastDay = () => activeDay() !== dayKey();
  const dayDate = key => new Date(key + "T12:00:00");
  const longDate = d => d.toLocaleDateString(L.locale, { weekday: "long", day: "numeric", month: "long" });
  const alreadyDone = () => t(pastDay() ? "Déjà fait ce jour-là ✓" : "Déjà fait aujourd'hui ✓ Reviens demain !");
  // Rien ne s'enregistre tant que les cases à l'écran ne sont pas celles du jour affiché.
  const dayReady = () => { if (S.checksDay === activeDay()) return true; reload("checks"); return false; };
  async function changeDay(set) {
    const before = activeDay();
    set(); S.confirmKey = null;
    if (activeDay() === before) return render();
    S.checks = new Set(); S.checksDay = ""; render();
    try { await fetchChecks(); } catch { toast(t("Impossible de lire les points pour l'instant. Recharge la page.")); }
    render();
  }
  function chooseDay(key) {
    const today = dayKey();
    if (key < today && key >= dayKey(monday(Date.now()))) void changeDay(() => { S.day = key; S.dayFrom = today; });
  }
  // Heure donnée à des points remis un jour passé : midi, ou juste après les derniers points de ce jour,
  // pour que « Annuler le dernier » enlève bien le dernier ajouté.
  function momentOf(childId, key) {
    const last = S.events.reduce((a, e) => (e.child_id === childId && dayKey(e.at) === key ? Math.max(a, e.at) : a), 0);
    const end = addDays(new Date(key + "T00:00:00"), 1).getTime() - 1;
    return new Date(Math.min(end, Math.max(dayDate(key).getTime(), last + 1000))).toISOString();
  }

  // ───────── Écritures ─────────
  function eventError(error) {
    const m = (error.message || "") + " " + (error.code || "");
    if (/deja_fait/.test(m)) return alreadyDone();
    if (/semaine_terminee/.test(m)) return t("Cette semaine est terminée 🔒 Ses points ne changent plus.");
    // PGRST202 : la fonction n'existe pas encore dans la base (supabase/jours-precedents.sql pas lancé)
    if (/PGRST202/.test(m)) return t("Les jours passés ne sont pas encore prêts. Réessaie plus tard.");
    return OOPS;
  }
  // Les missions comptent pour le jour affiché ; les achats, toujours pour aujourd'hui.
  async function addEvent(childId, points, label) {
    if (S.busy || (points > 0 && !dayReady())) return false;
    S.busy = true;
    const lbl = String(label).slice(0, 60);
    const { error } = points > 0 && pastDay()
      ? await sb.rpc("remettre_points", { fid: S.family.id, enfant: childId, nb: points, mission: lbl, quand: momentOf(childId, activeDay()) })
      : await sb.from("events").insert({ family_id: S.family.id, child_id: childId, points, label: lbl });
    S.busy = false;
    if (error) {
      toast(eventError(error));
      if (/deja_fait|semaine_terminee/.test(error.message || "")) { await fetchEvents(); render(); }
      return false;
    }
    await fetchEvents(); render(); return true;
  }
  async function removeEvent(id) {
    if (S.busy) return; S.busy = true;
    const { error } = await sb.from("events").delete().eq("id", id);
    S.busy = false;
    if (error) {
      if (!/semaine_terminee/.test(error.message || "")) return toast(OOPS);
      toast(t("Cette semaine est terminée 🔒 Ses points ne changent plus.")); await fetchEvents(); return render();
    }
    await fetchEvents(); render(); toast(t("Annulé"));
  }
  async function toggleCheck(childId, item) {
    if (S.busy || !dayReady()) return;
    S.busy = true;
    const key = childId + "|" + item, on = S.checks.has(key), day = activeDay();
    // affichage immédiat, puis enregistrement
    on ? S.checks.delete(key) : S.checks.add(key); renderPoints();
    const q = on
      ? sb.from("checks").delete().eq("child_id", childId).eq("day", day).eq("item", item)
      : sb.from("checks").insert({ family_id: S.family.id, child_id: childId, day, item });
    const { error } = await q;
    S.busy = false;
    if (error) { toast(OOPS); await fetchChecks(); renderPoints(); }
  }
  function armConfirm(key) {
    S.confirmKey = key; clearTimeout(S.confirmTimer);
    S.confirmTimer = setTimeout(() => { S.confirmKey = null; render(); }, 4000);
    render();
  }

  // ───────── Rendu ─────────
  function render() {
    if (!S.family) return;
    if (S.checksDay && S.checksDay !== activeDay()) reload("checks");
    show("#tab-admin", isAdmin()); showTopLogout();
    renderGuide(); renderPoints(); renderShop(); renderWeeks();
    if (isAdmin()) renderAdminLists();
  }
  function emptyKids() {
    if (!isAdmin()) return `<div class="empty">${t("Aucun enfant pour l'instant.")}${t(" Un parent administrateur peut les ajouter.")}</div>`;
    return `<div class="empty"><p>${t("Aucun enfant pour l'instant. Commence par ajouter ton enfant : c'est lui qui gagnera les points.")}</p>
      <a class="btn" href="#points" data-add-kid>${t("➕ Ajouter un enfant")}</a></div>`;
  }

  // ───────── Guide de démarrage ─────────
  // Pour l'administrateur d'une famille qui commence : 4 étapes sur « Mes points ».
  // Choix gardé sur l'appareil, par famille : « montre » (forcé), « masque » (fermé), sinon automatique :
  // le guide s'affiche tant que la famille n'a pas d'enfant ou pas encore de points.
  const guideKey = fid => "points-guide-" + fid;
  const stepKey = (fid, step) => "points-guide-" + fid + "-" + step;
  function guideShown() {
    if (!S.family || !isAdmin() || S.visiting) return false;
    const v = store.get(guideKey(S.family.id));
    if (v === "masque") return false;
    return v === "montre" || !S.children.length || !S.events.length;
  }
  function renderGuide() {
    const on = guideShown() && !S.oubli; show("#guide", on);
    if (!on) return;
    const fid = S.family.id, hasKid = S.children.length > 0;
    const done = { kid: hasKid, missions: !!store.get(stepKey(fid, "missions")), rewards: !!store.get(stepKey(fid, "rewards")), try: !!store.get(stepKey(fid, "try")) };
    Object.keys(done).forEach(k => {
      const li = $("#step-" + k); li.classList.toggle("done", done[k]);
      li.querySelector(".step-n").textContent = done[k] ? "✓" : String(Object.keys(done).indexOf(k) + 1);
    });
    show("#guide-kid-form", !hasKid);
    msg("#guide-kid-ok", hasKid ? t("{names} : c'est fait ! Tu peux ajouter d'autres enfants dans Administration.", { names: S.children.map(k => k.name).join(", ") }) : "");
    show("#guide-done", Object.values(done).every(Boolean));
  }
  // Va au bon endroit pour ajouter un enfant : le guide s'il est affiché, sinon la carte « Les enfants ».
  function focusAddKid() {
    const viaGuide = guideShown();
    location.hash = viaGuide ? "#points" : "#admin"; showView();
    const input = $(viaGuide ? "#guide-kid-name" : "#kid-name");
    input.closest(".card").scrollIntoView({ block: "start" });
    input.focus({ preventScroll: true });
  }
  async function addKid(name, character) {
    const row = { name: name.slice(0, 30), character, family_id: S.family.id, position: S.children.length };
    const { error } = await sb.from("children").insert(row);
    if (!error) toast(t("{name} est dans la famille ! 🎉", { name }));
    return !error;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-add-kid]"); if (!b) return;
    e.preventDefault(); focusAddKid();
  });
  $("#guide-kid-form").addEventListener("submit", async e => {
    e.preventDefault(); msg("#guide-kid-err");
    const name = $("#guide-kid-name").value.trim();
    if (!name) return msg("#guide-kid-err", t("Écris le prénom de l'enfant."));
    const char = window.CHARACTERS[S.children.length % window.CHARACTERS.length].id;
    if (!await addKid(name, char)) return msg("#guide-kid-err", OOPS);
    $("#guide-kid-name").value = "";
    await fetchChildren(); render();
  });
  $("#guide").addEventListener("click", e => {
    const b = e.target.closest("[data-guide]"); if (!b) return;
    const step = b.dataset.guide; store.set(stepKey(S.family.id, step), "1");
    if (step === "try") return renderGuide();
    e.preventDefault();
    location.hash = "#admin"; showView(); renderGuide();
    $(step === "missions" ? "#missions-card" : "#rewards-card").scrollIntoView({ block: "start" });
  });
  $("#guide-hide").addEventListener("click", () => { store.set(guideKey(S.family.id), "masque"); renderGuide(); toast(t("Guide masqué. Tu peux le revoir dans Administration.")); });
  $("#guide-show").addEventListener("click", () => { store.set(guideKey(S.family.id), "montre"); location.hash = "#points"; showView(); renderGuide(); $("#guide").scrollIntoView({ block: "start" }); });
  function kidHead(kid, right) {
    const c = charOf(kid);
    return `<div class="top"><div class="ident"><span class="avatar" aria-hidden="true">${c.icon}</span><h2 class="name">${esc(kid.name)}</h2></div>${right}</div>`;
  }

  // Chaque mission rapporte des points une seule fois par jour et par enfant
  // (la base le vérifie aussi, voir le déclencheur une_fois_par_jour dans schema.sql).
  const doneThatDay = (kidId, label) => { const day = activeDay(); return S.events.some(e => e.child_id === kidId && e.label === label && e.points > 0 && dayKey(e.at) === day); };

  // ───────── Mes points : missions à cocher, points et filtre par enfant ─────────
  // Le filtre (« Tous » ou un enfant) est gardé sur l'appareil, par famille.
  const filterKey = fid => "points-filtre-" + fid;
  function kidFilter() {
    const id = S.family && store.get(filterKey(S.family.id));
    return id && kidById(id) ? id : "";
  }
  function renderFilter() {
    const sel = kidFilter(), many = S.children.length > 1 && (!S.oubli || hasPast());
    show("#kid-filter", many);
    if (!many) return;
    const chip = (id, icon, label) => `<button type="button" class="chip" data-filter="${id}" aria-pressed="${sel === id}"><span aria-hidden="true">${icon}</span>${label}</button>`;
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc() ou catalogue du site
    $("#kid-filter").innerHTML = chip("", "👨‍👩‍👧‍👦", esc(t("Tous"))) + S.children.map(k => chip(k.id, charOf(k).icon, esc(k.name))).join("");
  }
  // Onglet « Jours oubliés » : les jours déjà passés de la semaine en cours.
  function renderDays() {
    show("#day-pick", S.oubli);
    if (!S.oubli) return;
    const mon = monday(Date.now()), today = dayKey(), sel = activeDay();
    show("#day-none", !hasPast());
    show("#day-hint", hasPast());
    // eslint-disable-next-line no-unsanitized/property -- relu : dates et noms des jours du site seulement
    $("#day-chips").innerHTML = DAYN.map((n, i) => ({ n, d: addDays(mon, i) })).filter(x => dayKey(x.d) < today)
      .map(({ n, d }) => `<button type="button" class="day-chip" data-day="${dayKey(d)}" aria-pressed="${dayKey(d) === sel}" aria-label="${esc(longDate(d))}"><span>${esc(n)}</span><b>${d.getDate()}</b></button>`).join("");
  }
  function routineBlock(k, part, st) {
    const r = st.routines[part], items = (r.items || []).filter(Boolean);
    const keyOf = i => part + ":" + i + ":" + items[i];
    const done = items.filter((_, i) => S.checks.has(k.id + "|" + keyOf(i))).length;
    const all = items.length > 0 && done === items.length;
    const given = doneThatDay(k.id, r.label);
    let bottom;
    if (given) {
      const ck = "unbonus|" + k.id + "|" + part, conf = S.confirmKey === ck;
      bottom = `<p class="given">${t(pastDay() ? "+{n} points gagnés ! 🎉" : part === "matin" ? "+{n} points gagnés ce matin ! 🎉" : "+{n} points gagnés ce soir ! 🎉", { n: r.points })}</p>`
        + `<button class="btn-undo ${conf ? "confirm" : ""}" data-unbonus="${k.id}|${part}">${conf ? t("Sûr ? Touche encore pour annuler") : t("↩︎ Annuler ces {n} points", { n: r.points })}</button>`;
    } else {
      bottom = `<button class="btn-bonus" data-bonus="${k.id}|${part}" ${all ? "" : "disabled"}>${all ? t("Tout est fait ! Prendre mes {n} points", { n: r.points }) : t("Encore {n} à faire", { n: items.length - done })}</button>`;
    }
    return `<div class="block"><div class="block-h"><b>${esc(r.icon)} ${esc(shown(r.label))}</b><span class="p">${t("{n} points · {done} / {all} cases", { n: r.points, done, all: items.length })}</span></div>
      ${items.map((lbl, i) => { const on = S.checks.has(k.id + "|" + keyOf(i));
        return `<button class="check ${on ? "done" : ""}" data-check="${k.id}" data-item="${esc(keyOf(i))}" aria-pressed="${on}"><span class="box">${on ? "✓" : ""}</span><span class="lbl">${esc(shown(lbl))}</span></button>`; }).join("")}
      ${bottom}
    </div>`;
  }
  function renderPoints() {
    const st = settings();
    const past = pastDay(), day = activeDay(), vide = S.oubli && !hasPast();
    try { $("#today").textContent = t(past ? "Tu remplis : {date}" : "Aujourd'hui : {date}", { date: longDate(dayDate(day)) }); } catch { /* sans effet */ }
    $("#today").classList.toggle("past", past);
    renderDays();
    show("#today", S.children.length > 0 && !vide);
    show("#print-btn-points", !S.oubli && isAdmin() && S.children.length > 0);
    renderFilter();
    const tasks = st.tasks.map((x, i) => ({ key: "t:" + i, icon: x.icon, label: x.label, pts: x.points }));
    const rules = [...["matin", "soir"].map(p => st.routines[p]), ...st.tasks];
    const sel = kidFilter(), kids = sel ? S.children.filter(k => k.id === sel) : S.children;
    show("#kids", !vide);
    $("#kids").classList.toggle("solo", !!sel);
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#kids").innerHTML = kids.length ? kids.map(k => {
      const hist = S.events.filter(e => e.child_id === k.id && (!past || dayKey(e.at) === day)).sort((a, b) => b.at - a.at).slice(0, 5), locked = hist.length && weekClosed(hist[0].at);
      return `<article class="kid" data-style="${kidStyle(k)}">
        ${kidHead(k, `<div class="total"><b>${total(k.id)}</b><span>${t("points")}</span></div>`)}
        ${["matin", "soir"].map(part => routineBlock(k, part, st)).join("")}
        ${tasks.length ? `<div><h3>${t("Autres missions")}</h3><div class="earn" data-style="margin-top:8px">
          ${tasks.map(b => {
            const fait = doneThatDay(k.id, b.label);
            return `<button class="btn-earn ${fait ? "fait" : ""}" data-earn="${k.id}|${b.key}" ${fait ? "disabled" : ""}><span class="ico" aria-hidden="true">${esc(b.icon)}</span>${esc(shown(b.label))}<span class="pts">${fait ? t(past ? "✓ fait" : "✓ fait aujourd'hui") : "+" + b.pts}</span></button>`;
          }).join("")}
        </div></div>` : ""}
        <div><h3>${t(past ? "Points de ce jour" : "Derniers points")}</h3>${hist.length ? `<ul class="history" data-style="margin-top:8px">${hist.map(e => `<li><span>${esc(shown(e.label))} <span class="when">${shortDate(e.at)}</span></span><span class="${e.points > 0 ? "plus" : "minus"}">${e.points > 0 ? "+" : ""}${e.points}</span></li>`).join("")}</ul>` : `<p class="hint" data-style="margin-top:8px">${t(past ? "Pas encore de points ce jour-là." : "Pas encore de points. Coche tes missions au-dessus !")}</p>`}</div>
        <button class="btn-undo" data-undo="${k.id}" ${hist.length && !locked ? "" : "disabled"}>${locked ? t("🔒 Semaine terminée, plus rien à annuler") : t("↩︎ Annuler le dernier")}</button>
      </article>`;
    }).join("") : guideShown() && !S.oubli ? "" : emptyKids();
    show("#rules", S.children.length > 0 && !vide);
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#rules").innerHTML = `<b>${t("Les règles, une fois par jour :")}</b> ${rules.map(b => `${esc(shown(b.label).toLowerCase())} = <b>${b.points > 1 ? t("{n} points", { n: b.points }) : t("1 point")}</b>`).join(" · ")}`;
  }

  function renderShop() {
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#shop-wallets").innerHTML = S.children.map(k => `<div class="wallet" data-style="${kidStyle(k)}"><span class="wi" aria-hidden="true">${charOf(k).icon}</span><span>${esc(k.name)}</span><b>${total(k.id)}</b></div>`).join("") || emptyKids();
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#shop-items").innerHTML = S.rewards.length ? byCost().map(r => {
      const kids = S.children.filter(k => !r.child_ids || !r.child_ids.length || r.child_ids.includes(k.id));
      return `<article class="item"><div class="item-ico" aria-hidden="true">${esc(r.icon)}</div>
        <h3 class="item-t">${esc(shown(r.title))}</h3><p class="price">${t("{n} points", { n: costOf(r) })}</p>
        <div class="buy-row">${kids.map(k => { const tot = total(k.id), ok = tot >= costOf(r), key = "shop|" + k.id + "|" + r.id, conf = S.confirmKey === key;
          return `<button class="btn-buy ${conf ? "confirm" : ""}" data-style="${kidStyle(k)}" data-buy="${k.id}|${r.id}" ${ok ? "" : "disabled"}>${conf ? t("Sûr ? Oui !") : ok ? t("Acheter pour {name}", { name: esc(k.name) }) : t("{name} : encore {n}", { name: esc(k.name), n: costOf(r) - tot })}</button>`; }).join("")}</div></article>`;
    }).join("") : `<div class="empty">${t("Le catalogue est vide.")}${isAdmin() ? t(" Ajoute des récompenses dans {link}.", { link: `<a href="#admin">${t("⚙️ Administration")}</a>` }) : ""}</div>`;
    const bought = S.events.filter(e => e.points < 0).sort((a, b) => b.at - a.at).slice(0, 10);
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#shop-history").innerHTML = bought.length ? bought.map(e => `<li><span>${esc((kidById(e.child_id) || {}).name || "?")} : ${esc(shown(e.label))} <span class="when">${shortDate(e.at)}</span></span><span class="minus">${e.points}</span></li>`).join("") : `<li><span>${t("Rien acheté pour l'instant.")}</span></li>`;
  }

  // ───── Semaines et année ─────
  function weekStats() {
    const st = settings(), earned = {}, miss = {}, buys = {};
    S.children.forEach(k => { earned[k.id] = {}; miss[k.id] = {}; buys[k.id] = {}; });
    S.events.forEach(e => {
      if (!earned[e.child_id]) return;
      const dk = dayKey(e.at);
      if (e.points > 0) {
        earned[e.child_id][dk] = (earned[e.child_id][dk] || 0) + e.points;
        if (e.label === st.routines.matin.label) (miss[e.child_id][dk] = miss[e.child_id][dk] || {}).m = 1;
        if (e.label === st.routines.soir.label) (miss[e.child_id][dk] = miss[e.child_id][dk] || {}).s = 1;
      } else { const wk = dayKey(monday(e.at)); (buys[e.child_id][wk] = buys[e.child_id][wk] || []).push(e.label); }
    });
    return { earned, miss, buys };
  }
  const weekTotal = (st, kid, mon) => { let t = 0; for (let i = 0; i < 7; i++) t += st.earned[kid][dayKey(addDays(mon, i))] || 0; return t; };

  function renderWeeks() {
    const st = weekStats(), todayK = dayKey(), mon = monday(Date.now());
    $("#wk-range").textContent = t("Du {from} au {to}", { from: shortDate(mon), to: shortDate(addDays(mon, 6)) });
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#wk-now").innerHTML = S.children.length ? S.children.map(k => {
      const tot = weekTotal(st, k.id, mon);
      let done = 0, poss = 0, best = 0;
      const days = DAYN.map((n, i) => { const dk = dayKey(addDays(mon, i)), fut = dk > todayK, p = st.earned[k.id][dk] || 0, m = st.miss[k.id][dk] || {};
        if (!fut) { poss += 2; done += (m.m ? 1 : 0) + (m.s ? 1 : 0); best = Math.max(best, p); }
        return `<div class="w-day ${dk === todayK ? "today" : ""} ${fut ? "future" : ""}">${n}<div class="w-dots"><i class="w-dot ${m.m ? "ok" : ""}"></i><i class="w-dot ${m.s ? "ok" : ""}"></i></div><span class="w-pts">${fut ? "·" : p ? "+" + p : "0"}</span></div>`; }).join("");
      const b = st.buys[k.id][dayKey(mon)];
      return `<article class="kid" data-style="${kidStyle(k)}">
        ${kidHead(k, `<div class="w-goal"><b>${tot}</b>${t("points cette semaine")}</div>`)}
        <div class="w-days">${days}</div>
        <div class="w-stats"><div class="w-stat"><b>${done}/${poss}</b><span>${t("missions faites")}</span></div><div class="w-stat"><b>${best}</b><span>${t("meilleur jour")}</span></div><div class="w-stat"><b>${b ? esc(b.map(shown).join(", ")) : "—"}</b><span>${t("acheté")}</span></div></div>
      </article>`;
    }).join("") : emptyKids();

    const firstAt = S.events.length ? Math.min(...S.events.map(e => e.at)) : Date.now();
    const weeks = []; for (let w = monday(firstAt); w <= mon; w = addDays(w, 7)) weeks.push(w);
    // Graphique des 8 dernières semaines
    const kids = S.children, cw = weeks.slice(-8), W = 640, H = 250, pl = 34, pb = 34, pt = 30, iw = W - pl - 10, ih = H - pt - pb;
    const gw = iw / Math.max(cw.length, 1), bw = Math.max(6, Math.min(26, gw / (kids.length + 1.2)));
    const vals = cw.map(w => kids.map(k => weekTotal(st, k.id, w)));
    const max = Math.max(40, Math.ceil(Math.max(0, ...vals.flat()) / 10) * 10), y = v => pt + ih - v / max * ih;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Points gagnés par semaine")}">`;
    for (let v = 0; v <= max; v += max > 80 ? 20 : 10) s += `<line x1="${pl}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--soft)">${v}</text>`;
    cw.forEach((w, i) => { const cx = pl + gw * i + gw / 2, last = i === cw.length - 1, x0 = cx - (kids.length * (bw + 4)) / 2;
      kids.forEach((k, j) => { const v = vals[i][j], x = x0 + j * (bw + 4); s += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="5" fill="${charOf(k).color}"><title>${t("{name} : {n} points", { name: esc(k.name), n: v })}</title></rect>${bw >= 14 ? `<text x="${x + bw / 2}" y="${y(v) - 5}" text-anchor="middle" font-size="11" font-weight="800" fill="var(--ink)">${v}</text>` : ""}`; });
      s += `<text x="${cx}" y="${H - 12}" text-anchor="middle" font-size="11" font-weight="${last ? 800 : 600}" fill="var(--soft)">${last ? t("Cette semaine") : shortDate(w)}</text>`; });
    let lx = pl; kids.forEach(k => { s += `<rect x="${lx}" y="4" width="10" height="10" rx="3" fill="${charOf(k).color}"/><text x="${lx + 14}" y="13" font-size="11" font-weight="800" fill="var(--ink)">${esc(k.name)}</text>`; lx += 24 + k.name.length * 7; });
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#wk-chart").innerHTML = s + "</svg>";

    const past = weeks.slice(0, -1).reverse();
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#wk-past").innerHTML = past.length && kids.length ? past.map(w => `<article class="w-week"><div class="w-when">${t("Semaine")} <span title="${t("Semaine terminée : ses points ne changent plus")}">🔒</span><small>${shortDate(w)} – ${shortDate(addDays(w, 6))}</small></div><div class="w-week-kids">
      ${kids.map(k => { const p = weekTotal(st, k.id, w), b = st.buys[k.id][dayKey(w)];
        return `<div class="w-wk" data-style="${kidStyle(k)}"><div class="w-row"><span class="w-n">${esc(k.name)}</span><span>${p} pts</span></div>
        <span class="w-note">${b ? "🎁 " + esc(b.map(shown).join(", ")) : t("Rien acheté")}</span></div>`; }).join("")}</div></article>`).join("")
      : `<p class="w-empty">${t("Pas encore de semaine terminée. La première apparaîtra ici lundi prochain.")}</p>`;
    renderYear(st);
  }

  function renderYear(st) {
    const yr = S.yearShown, jan1 = new Date(yr, 0, 1), start = monday(jan1), cell = 12, gap = 2, pl = 34, ptop = 18, todayK = dayKey();
    $("#year-lbl").textContent = yr;
    const nWeeks = Math.floor((monday(new Date(yr, 11, 31)) - start) / 864e5 / 7 + 0.01) + 1;
    const W = pl + nWeeks * (cell + gap) + 4, H = ptop + 7 * (cell + gap) + 2;
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#year").innerHTML = S.children.length ? S.children.map(k => {
      const col = charOf(k).color;
      let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Points de {name} jour par jour en {year}", { name: esc(k.name), year: yr })}">`;
      MONTHS.forEach((m, i) => { const c = Math.floor((monday(new Date(yr, i, 1)) - start) / 864e5 / 7 + 0.01); svg += `<text x="${pl + c * (cell + gap)}" y="11" font-size="10" font-weight="700" fill="var(--soft)">${m}</text>`; });
      [DAYN[0], "", DAYN[2], "", DAYN[4], "", DAYN[6]].forEach((n, r) => { if (n) svg += `<text x="${pl - 6}" y="${ptop + r * (cell + gap) + 10}" text-anchor="end" font-size="9" fill="var(--soft)">${n}</text>`; });
      let yearTot = 0; const mt = Array(12).fill(0);
      for (let d = new Date(jan1); d.getFullYear() === yr; d = addDays(d, 1)) {
        const dk = dayKey(d), p = st.earned[k.id][dk] || 0, c = Math.floor((monday(d) - start) / 864e5 / 7 + 0.01), r = (d.getDay() + 6) % 7, x = pl + c * (cell + gap), yy = ptop + r * (cell + gap);
        yearTot += p; mt[d.getMonth()] += p;
        svg += `<rect x="${x}" y="${yy}" width="${cell}" height="${cell}" rx="3" fill="var(--line)" ${dk > todayK ? 'opacity=".45"' : ""}><title>${t("{date} : {n} points", { date: shortDate(d), n: p })}</title></rect>`;
        if (p) svg += `<rect x="${x}" y="${yy}" width="${cell}" height="${cell}" rx="3" fill="${col}" opacity="${p < 4 ? .35 : p < 7 ? .65 : 1}"><title>${t("{date} : {n} points", { date: shortDate(d), n: p })}</title></rect>`;
        if (dk === todayK) svg += `<rect x="${x - 1}" y="${yy - 1}" width="${cell + 2}" height="${cell + 2}" rx="4" fill="none" stroke="var(--gold)" stroke-width="2"/>`;
      }
      return `<div class="year-kid"><div class="year-name"><span data-style="color:${col}">${charOf(k).icon} ${esc(k.name)}</span><span>${t("{n} points en {year}", { n: yearTot, year: yr })}</span></div>
        <div class="year-scroll">${svg}</svg></div>
        <div class="months">${MONTHS.map((m, i) => `<div class="month">${m}<b>${mt[i]}</b></div>`).join("")}</div></div>`;
    }).join("") + `<p class="w-empty" data-style="font-size:13px">${t("Chaque petit carré est un jour. Plus il est foncé, plus il y a eu de points ce jour-là.")}</p>` : emptyKids();
  }

  // ───── Administration ─────
  const euro = n => { try { return n.toLocaleString(L.locale, { style: "currency", currency: "EUR" }); } catch { return n.toFixed(2) + " €"; } };
  function renderReport() {
    const st = settings();
    $("#rate-info").textContent = st.maxWeek > 0
      ? t("Soit {max} points au maximum par semaine et par enfant : 1 point vaut environ {value}. Par jour : {list}.", { max: st.maxWeek, value: euro(st.euroPerPoint), list: [st.routines.matin, st.routines.soir, ...st.tasks].map(m => `${shown(m.label).toLowerCase()} ${m.points} pt${m.points > 1 ? "s" : ""}`).join(", ") })
      : t("Ajoute des missions pour calculer la valeur d'un point.");
    const rate = st.euroPerPoint, mon = monday(Date.now()), end = addDays(mon, 7);
    $("#rp-range").textContent = t("Du {from} au {to}", { from: shortDate(mon), to: shortDate(addDays(mon, 6)) });
    const rows = S.children.map(k => {
      const wk = S.events.filter(e => e.child_id === k.id && e.at >= mon && e.at < end);
      const won = wk.filter(e => e.points > 0).reduce((a, e) => a + e.points, 0), spent = -wk.filter(e => e.points < 0).reduce((a, e) => a + e.points, 0);
      return { k, won, spent, bal: total(k.id) };
    });
    const sum = f => rows.reduce((a, r) => a + r[f], 0);
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#report").innerHTML = `<thead><tr>${["Enfant", "Gagnés", "Dépensés", "Valeur gagnée", "Solde", "Valeur du solde"].map(h => `<th>${t(h)}</th>`).join("")}</tr></thead>
      <tbody>${rows.length ? rows.map(r => `<tr><td data-style="color:${charOf(r.k).color}">${charOf(r.k).icon} ${esc(r.k.name)}</td><td>${r.won} pts</td><td>${r.spent} pts</td><td>${euro(r.won * rate)}</td><td>${r.bal} pts</td><td>${euro(r.bal * rate)}</td></tr>`).join("") : `<tr><td colspan="6">${t("Pas encore d'enfant.")}</td></tr>`}</tbody>
      ${rows.length ? `<tfoot><tr><td>${t("Total famille")}</td><td>${sum("won")} pts</td><td>${sum("spent")} pts</td><td>${euro(sum("won") * rate)}</td><td>${sum("bal")} pts</td><td>${euro(sum("bal") * rate)}</td></tr></tfoot>` : ""}`;
  }
  $("#rate-form").addEventListener("submit", async e => {
    e.preventDefault();
    const v = Number(String($("#rate").value).replace(",", "."));
    if (!(v >= 0 && v <= 1000)) return toast(t("Mets une somme entre 0 et 1000 €."));
    const next = Object.assign({}, S.family.settings || {}, { weeklyBudget: Math.round(v * 100) / 100 });
    delete next.euroPerPoint;
    const { error } = await sb.from("families").update({ settings: next }).eq("id", S.family.id);
    if (error) return toast(OOPS);
    S.family.settings = next; render(); toast(t("Budget de la semaine enregistré ✓"));
  });
  function renderAdminLists() {
    renderReport();
    $("#invite-code").textContent = S.family.invite_code || "";
    show("#print-row", S.children.length > 0);
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#admin-kids").innerHTML = S.children.length ? S.children.map(k => { const c = charOf(k), delKey = "delkid|" + k.id;
      return `<div class="akid" data-style="${kidStyle(k)}"><span class="avatar" aria-hidden="true">${c.icon}</span><div class="grow"><b>${esc(k.name)}</b><small>${esc(c.name)}</small></div>
        <button class="btn ghost small" data-editkid="${k.id}">${t("Modifier")}</button><button class="btn ghost small" data-delkid="${k.id}">${t(S.confirmKey === delKey ? "Sûr ? Ses points seront effacés" : "Supprimer")}</button></div>`; }).join("")
      : `<p class="hint">${t("Pas encore d'enfant. Ajoute le premier avec le formulaire ci-dessous.")}</p>`;
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#admin-rewards").innerHTML = S.rewards.length ? byCost().map(r => { const who = !r.child_ids || !r.child_ids.length ? t("Pour tous") : t("Pour {names}", { names: r.child_ids.map(id => (kidById(id) || {}).name).filter(Boolean).map(esc).join(", ") }), key = "delrw|" + r.id;
      return `<div class="akid"><span class="avatar" aria-hidden="true" data-style="border-color:var(--gold)">${esc(r.icon)}</span><div class="grow"><b data-style="color:var(--ink)">${esc(shown(r.title))}</b><small>${t("{n} points (≈ {eur}) · {who}", { n: costOf(r), eur: euro(Number(r.price_eur) > 0 ? Number(r.price_eur) : r.cost * settings().euroPerPoint), who })}</small></div><button class="btn ghost small" data-delrw="${r.id}">${t(S.confirmKey === key ? "Sûr ? Enlever" : "Enlever")}</button></div>`; }).join("")
      : `<p class="hint">${t("Aucune récompense pour l'instant.")}</p>`;
    const forSel = $("#rw-for"), cur = forSel.value;
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    forSel.innerHTML = `<option value="">${t("Tous les enfants")}</option>` + S.children.map(k => `<option value="${k.id}">${esc(k.name)}</option>`).join("");
    if ([...forSel.options].some(o => o.value === cur)) forSel.value = cur;
    $("#reset-btn").textContent = t(S.resetArmed ? "Sûr ? Les points de cette semaine seront effacés" : "Remettre la semaine à zéro");
    $("#reset-btn").classList.toggle("confirm", S.resetArmed);
  }
  // ───────── Imprimer les missions : une page A4 par enfant, à afficher dans sa chambre ─────────
  // Une grille à cocher du lundi au dimanche (missions du matin, du soir et autres missions), les points de chaque
  // mission et les récompenses qu'il peut s'offrir. Seules ces feuilles sortent à l'impression (voir style.css).
  function printSheets() {
    const st = settings(), days = DAYN.map(d => `<th class="ps-day">${esc(d)}</th>`).join("");
    const boxes = `<td class="ps-box"></td>`.repeat(7);
    const section = (icon, title, note) => `<tr class="ps-sec"><th colspan="9"><span aria-hidden="true">${esc(icon)}</span> ${esc(title)}${note ? ` <small>${note}</small>` : ""}</th></tr>`;
    const row = (label, pts) => `<tr><td class="ps-lbl">${esc(label)}</td><td class="ps-pts"><span class="ps-n">${pts}</span></td>${boxes}</tr>`;
    const routine = part => {
      const r = st.routines[part], items = (r.items || []).filter(Boolean);
      if (!items.length) return "";
      return section(r.icon, shown(r.label), t("{n} points quand tout est fait", { n: r.points })) + items.map(i => row(shown(i), "")).join("");
    };
    return S.children.map(k => {
      const c = charOf(k);
      const rewards = byCost().filter(r => !r.child_ids || !r.child_ids.length || r.child_ids.includes(k.id));
      return `<article class="sheet" data-style="${kidStyle(k)}">
        <header class="ps-head"><span class="ps-avatar" aria-hidden="true">${c.icon}</span>
          <div><h1>${t("Les missions de {name}", { name: esc(k.name) })}</h1><p>${t("Semaine du ........ au ........")}</p></div></header>
        <table class="ps-grid"><thead><tr><th class="ps-lbl">${t("Mission")}</th><th class="ps-pts">${t("Points")}</th>${days}</tr></thead>
          <tbody>${routine("matin")}${routine("soir")}
          ${st.tasks.length ? section("⭐", t("Autres missions")) + st.tasks.map(x => row(`${x.icon} ${shown(x.label)}`, "+" + x.points)).join("") : ""}</tbody></table>
        <p class="ps-tip">${t("Coche la case du jour quand c'est fait. Chaque mission compte une fois par jour.")}</p>
        <div class="ps-foot">
          <div class="ps-total">${t("Mes points de la semaine :")} <span class="ps-blank"></span></div>
          ${rewards.length ? `<div class="ps-rewards"><b>${t("Ce que je peux m'offrir")}</b><ul>${rewards.map(r => `<li><span aria-hidden="true">${esc(r.icon)}</span> ${esc(shown(r.title))} : <b>${t("{n} points", { n: costOf(r) })}</b></li>`).join("")}</ul></div>` : ""}
        </div>
      </article>`;
    }).join("");
  }
  const printMissions = () => {
    if (!S.children.length) return;
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#print-sheets").innerHTML = printSheets();
    applyStyles($("#print-sheets")); // couleurs de chaque enfant posées tout de suite, avant l'impression
    document.body.classList.add("printing");
    window.print();
  };
  // Le bouton est en haut de l'administration, et aussi sur « Mes points » pour les parents administrateurs.
  $("#print-btn").addEventListener("click", printMissions);
  $("#print-btn-points").addEventListener("click", printMissions);
  window.addEventListener("afterprint", () => document.body.classList.remove("printing"));
  function fillAdminForms() {
    const st = settings();
    $("#fam-name").value = S.family.name;
    $("#rate").value = st.weeklyBudget;
    ["matin", "soir"].forEach(p => { $("#m-" + p + "-pts").value = st.routines[p].weight; $("#m-" + p + "-items").value = (st.routines[p].items || []).map(shown).join("\n"); });
    $("#task-rows").innerHTML = ""; st.tasks.forEach(t => addTaskRow(t));
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#rw-icon").innerHTML = REWARD_ICONS.map(i => `<option value="${i}">${i}</option>`).join("");
    resetKidForm();
    S.adminFilled = true;
  }
  function addTaskRow(task) {
    task = task || { label: "", icon: "⭐", weight: 1 };
    const row = document.createElement("div"); row.className = "task-row";
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    row.innerHTML = `<label>${t("Image")}<select class="t-icon">${TASK_ICONS.concat(TASK_ICONS.includes(task.icon) ? [] : [task.icon]).map(i => `<option ${i === task.icon ? "selected" : ""}>${esc(i)}</option>`).join("")}</select></label>
      <label>${t("Nom")}<input class="t-label" type="text" maxlength="30" value="${esc(shown(task.label))}" placeholder="${t("Ex. : Mettre la table")}"></label>
      <label>${t("Poids (1 à 10)")}<input class="t-pts" type="number" min="1" max="10" value="${Number(task.weight) || 1}"></label>
      <button class="btn ghost small" type="button" data-rmtask>${t("Enlever")}</button>`;
    $("#task-rows").appendChild(row);
  }
  $("#add-task").addEventListener("click", () => addTaskRow());
  $("#task-rows").addEventListener("click", e => { const b = e.target.closest("[data-rmtask]"); if (b) b.closest(".task-row").remove(); });

  function renderCharPicker() {
    // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
    $("#char-picker").innerHTML = window.CHARACTERS.map(L.char).map(c => `<button type="button" class="char" data-style="--c:${c.color}" data-char="${c.id}" aria-pressed="${c.id === S.pickedChar}"><span class="ci" aria-hidden="true">${c.icon}</span><b>${esc(c.name)}</b><small>${esc(c.powerName)}</small></button>`).join("");
  }
  function resetKidForm() {
    S.editingKid = null; S.pickedChar = window.CHARACTERS[S.children.length % window.CHARACTERS.length].id;
    $("#kid-name").value = "";
    $("#kid-form-title").textContent = t("Ajouter un enfant"); $("#kid-submit").textContent = t("Ajouter l'enfant");
    show("#kid-cancel", false); msg("#kid-err"); renderCharPicker();
  }
  $("#char-picker").addEventListener("click", e => { const b = e.target.closest("[data-char]"); if (!b) return; S.pickedChar = b.dataset.char; renderCharPicker(); });
  $("#kid-cancel").addEventListener("click", resetKidForm);
  $("#kid-form").addEventListener("submit", async e => {
    e.preventDefault(); msg("#kid-err");
    const name = $("#kid-name").value.trim();
    if (!name) return msg("#kid-err", t("Écris le prénom de l'enfant."));
    if (S.editingKid) {
      const { error } = await sb.from("children").update({ name: name.slice(0, 30), character: S.pickedChar }).eq("id", S.editingKid);
      if (error) return msg("#kid-err", OOPS);
      toast(t("Fiche modifiée ✓"));
    } else if (!await addKid(name, S.pickedChar)) return msg("#kid-err", OOPS);
    await fetchChildren(); resetKidForm(); render();
  });
  $("#fam-form").addEventListener("submit", async e => {
    e.preventDefault();
    const name = $("#fam-name").value.trim(); if (!name) return toast(t("Le nom ne peut pas être vide."));
    const { error } = await sb.from("families").update({ name: name.slice(0, 60) }).eq("id", S.family.id);
    if (error) return toast(OOPS);
    S.family.name = name; $("#title").textContent = name;
    const o = $(`#family-switch option[value="${S.family.id}"]`); if (o) o.textContent = name;
    toast(t("Nom enregistré ✓"));
  });
  $("#copy-code").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(S.family.invite_code); toast(t("Code copié ✓")); }
    catch { const r = document.createRange(); r.selectNodeContents($("#invite-code")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast(t("Code sélectionné : fais Copier.")); }
  });
  $("#new-code").addEventListener("click", async () => {
    const { data, error } = await sb.rpc("new_invite_code", { fid: S.family.id });
    if (error) return toast(OOPS);
    S.family.invite_code = data; renderAdminLists(); toast(t("Nouveau code créé. L'ancien ne marche plus."));
  });
  $("#missions-form").addEventListener("submit", async e => {
    e.preventDefault(); msg("#missions-err");
    const cur = settings(), routines = {};
    for (const p of ["matin", "soir"]) {
      const pts = Math.round(Number($("#m-" + p + "-pts").value));
      const items = $("#m-" + p + "-items").value.split("\n").map(s => L.raw(s.trim())).filter(Boolean).map(s => s.slice(0, 60)).slice(0, 15);
      if (!(pts >= 1 && pts <= 10)) return msg("#missions-err", t("Le poids doit être entre 1 et 10."));
      if (!items.length) return msg("#missions-err", t(p === "matin" ? "Écris au moins une mission du matin." : "Écris au moins une mission du soir."));
      routines[p] = { label: cur.routines[p].label, icon: cur.routines[p].icon, weight: pts, items };
    }
    const tasks = [];
    for (const row of $$("#task-rows .task-row")) {
      const label = L.raw(row.querySelector(".t-label").value.trim()).slice(0, 30), pts = Math.round(Number(row.querySelector(".t-pts").value));
      if (!label) continue;
      if (!(pts >= 1 && pts <= 10)) return msg("#missions-err", t("Le poids de « {label} » doit être entre 1 et 10.", { label: shown(label) }));
      tasks.push({ label, icon: row.querySelector(".t-icon").value, weight: pts });
    }
    // Le budget de la semaine reste le même : la valeur d'un point s'ajuste aux nouvelles missions.
    const next = { routines, tasks, weeklyBudget: cur.weeklyBudget };
    const { error } = await sb.from("families").update({ settings: next }).eq("id", S.family.id);
    if (error) return msg("#missions-err", OOPS);
    S.family.settings = next; render(); toast(t("Missions enregistrées ✓"));
  });
  // Le parent donne le prix en euros ; le site le change en points avec la valeur d'un point
  // (budget de la semaine ÷ points possibles). Les points sont gardés : changer le budget ne change pas les récompenses déjà créées.
  const rwPrice = () => Number(String($("#rw-price").value).replace(",", "."));
  function showRwPoints() {
    const eur = rwPrice(), n = pointsFor(eur);
    $("#rw-points").textContent = n ? t("Soit {n} points (1 point ≈ {value}).", { n, value: euro(settings().euroPerPoint) })
      : t("Écris le prix en euros : le site calcule le nombre de points avec la valeur d'un point.");
  }
  $("#rw-price").addEventListener("input", showRwPoints);
  $("#reward-form").addEventListener("submit", async e => {
    e.preventDefault(); msg("#rw-err");
    const title = $("#rw-title").value.trim(), price = rwPrice(), cost = pointsFor(price), forId = $("#rw-for").value;
    if (!title) return msg("#rw-err", t("Écris le nom de la récompense."));
    if (!(price > 0 && price <= 1000)) return msg("#rw-err", t("Mets un prix entre 0,01 et 1000 €."));
    if (!cost) return msg("#rw-err", t("Ajoute d'abord des missions : le site en a besoin pour calculer la valeur d'un point."));
    if (cost > 9999) return msg("#rw-err", t("Ce prix fait plus de 9999 points. Augmente le budget de la semaine ou baisse le prix."));
    const row = { family_id: S.family.id, title: title.slice(0, 40), cost, price_eur: Math.round(price * 100) / 100, icon: $("#rw-icon").value, child_ids: forId ? [forId] : null };
    let { error } = await sb.from("rewards").insert(row);
    if (error && /price_eur/.test(error.message || "")) { delete row.price_eur; ({ error } = await sb.from("rewards").insert(row)); } // base pas encore à jour
    if (error) return msg("#rw-err", OOPS);
    $("#rw-title").value = ""; $("#rw-price").value = ""; showRwPoints();
    await fetchRewards(); render(); toast(t("{title} est dans le catalogue ! 🎁", { title }));
  });
  $("#reset-btn").addEventListener("click", async () => {
    if (!S.resetArmed) { S.resetArmed = true; setTimeout(() => { S.resetArmed = false; renderAdminLists(); }, 5000); return renderAdminLists(); }
    S.resetArmed = false;
    // Seule la semaine en cours est effacée : les semaines terminées restent (voir semaines-terminees.sql).
    const { error } = await sb.rpc("remettre_semaine_a_zero", { fid: S.family.id });
    if (error) toast(OOPS); else toast(t("Les points de la semaine sont remis à zéro."));
    await Promise.all([fetchEvents(), fetchChecks()]); render();
  });

  // ───────── Quitter ou supprimer la famille ─────────
  // Il faut appuyer deux fois (la 2e fois dans les 5 secondes) : c'est la confirmation.
  const OUT_TXT = {
    "leave-btn": ["Quitter la famille", "Sûr ? Appuie encore pour quitter"],
    "leave-top": ["Quitter la famille", "Sûr ? Appuie encore pour quitter"],
    "delete-fam-btn": ["Supprimer la famille", "Sûr ? Tout sera effacé pour tout le monde"]
  };
  function confirmed(btn) {
    const [normal, sure] = OUT_TXT[btn.id];
    if (S.outArmed === btn.id) { S.outArmed = null; btn.textContent = t(normal); btn.classList.remove("confirm"); return true; }
    S.outArmed = btn.id; btn.textContent = t(sure); btn.classList.add("confirm");
    setTimeout(() => { if (S.outArmed === btn.id) { S.outArmed = null; btn.textContent = t(normal); btn.classList.remove("confirm"); } }, 5000);
    return false;
  }
  async function leaveOrDelete(btn, fn, done) {
    if (!S.family || S.visiting || !confirmed(btn)) return;
    btn.disabled = true;
    const { error } = await sb.rpc(fn, { fid: S.family.id });
    btn.disabled = false;
    if (error) return toast(OOPS);
    stopRealtime(); S.family = null; store.set("points-family", "");
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    toast(done);
    await loadFamilies(); // plus de famille : retour au choix « Créer » ou « Rejoindre »
  }
  ["#leave-btn", "#leave-top"].forEach(id => $(id).addEventListener("click", e => leaveOrDelete(e.currentTarget, "leave_family", t("Tu as quitté la famille."))));
  $("#delete-fam-btn").addEventListener("click", e => leaveOrDelete(e.currentTarget, "delete_family", t("La famille a été supprimée.")));

  // ───────── Clics ─────────
  document.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b || b.disabled || !S.family) return;
    const d = b.dataset;
    if (d.earn) {
      const [kid, key] = d.earn.split("|"), item = settings().tasks[Number(key.slice(2))];
      if (!item) return;
      if (doneThatDay(kid, item.label)) return toast(alreadyDone());
      if (await addEvent(kid, item.points, item.label)) toast(t("Bravo {name} ! +{n} points", { name: (kidById(kid) || {}).name, n: item.points }));
    } else if (d.undo) {
      const last = S.events.filter(x => x.child_id === d.undo && (!pastDay() || dayKey(x.at) === activeDay())).sort((x, y) => y.at - x.at)[0];
      if (last && !weekClosed(last.at)) void removeEvent(last.id);
    } else if (d.check) {
      const kid = kidById(d.check);
      if (!b.classList.contains("done") && kid) playPower(b, kid);
      void toggleCheck(d.check, d.item);
    } else if (d.bonus) {
      const [kid, part] = d.bonus.split("|"), r = settings().routines[part];
      if (doneThatDay(kid, r.label)) return toast(alreadyDone());
      if (await addEvent(kid, r.points, r.label)) toast(t("Bravo {name} ! +{n} points", { name: (kidById(kid) || {}).name, n: r.points }));
    } else if (d.unbonus) {
      const [kid, part] = d.unbonus.split("|"), r = settings().routines[part], key = "unbonus|" + kid + "|" + part;
      if (!r) return;
      if (S.confirmKey !== key) return armConfirm(key);
      S.confirmKey = null; clearTimeout(S.confirmTimer);
      const day = activeDay();
      const ev = S.events.filter(x => x.child_id === kid && x.label === r.label && x.points > 0 && dayKey(x.at) === day).sort((x, y) => y.at - x.at)[0];
      if (ev) void removeEvent(ev.id); else render();
    } else if (d.buy) {
      const [kid, rid] = d.buy.split("|"), key = "shop|" + kid + "|" + rid;
      if (S.confirmKey !== key) return armConfirm(key);
      S.confirmKey = null;
      const r = S.rewards.find(x => x.id === rid);
      if (!r || total(kid) < costOf(r)) return render();
      if (await addEvent(kid, -costOf(r), r.title)) toast(t("Super ! {title} pour {name} 🎁", { title: shown(r.title), name: (kidById(kid) || {}).name }));
    } else if (d.day) {
      chooseDay(d.day);
    } else if ("filter" in d) {
      store.set(filterKey(S.family.id), d.filter); renderPoints();
    } else if (d.year) {
      S.yearShown += Number(d.year); renderWeeks();
    } else if (d.editkid) {
      const k = kidById(d.editkid); if (!k) return;
      S.editingKid = k.id; S.pickedChar = k.character;
      $("#kid-name").value = k.name;
      $("#kid-form-title").textContent = t("Modifier {name}", { name: k.name }); $("#kid-submit").textContent = t("Enregistrer");
      show("#kid-cancel", true); renderCharPicker();
      $("#kid-form").scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
    } else if (d.delkid) {
      const key = "delkid|" + d.delkid;
      if (S.confirmKey !== key) return armConfirm(key);
      S.confirmKey = null;
      const { error } = await sb.from("children").delete().eq("id", d.delkid);
      if (error) return toast(OOPS);
      await Promise.all([fetchChildren(), fetchEvents()]); render(); toast(t("Enfant supprimé"));
    } else if (d.delrw) {
      const key = "delrw|" + d.delrw;
      if (S.confirmKey !== key) return armConfirm(key);
      S.confirmKey = null;
      const { error } = await sb.from("rewards").delete().eq("id", d.delrw);
      if (error) return toast(OOPS);
      await fetchRewards(); render(); toast(t("Récompense enlevée"));
    }
  });

  // ───────── Onglets ─────────
  // « #a-faire » (ancienne page des missions, fusionnée dans « Mes points ») mène à « Mes points ».
  const VIEWS = { "#oublis": "oubli", "#catalogue": "shop", "#semaines": "weeks", "#admin": "admin" };
  function showView() {
    if (location.hash === "#a-faire") history.replaceState(null, "", "#points");
    let v = VIEWS[location.hash] || "points";
    if (v === "admin" && !isAdmin()) v = "points";
    $$(".view").forEach(el => (el.hidden = el.dataset.view !== (v === "oubli" ? "points" : v)));
    if (S.oubli !== (v === "oubli")) void changeDay(() => { S.oubli = v === "oubli"; S.day = ""; });
    if (S.screen === "app") compter(v);
    $$(".tab").forEach(t => t.setAttribute("aria-current", t.dataset.view === v ? "page" : "false"));
    show("#don-pill", !!kofi && v === "points"); // « Soutenir Basile » : seulement sur « Mes points »
    if (v === "admin" && S.family && !S.adminFilled) fillAdminForms();
    if (v === "admin" && S.family) sb.from("family_members").select("user_id, role", { count: "exact" }).eq("family_id", S.family.id).then(({ data }) => {
      if (!data) return; const n = data.length, a = data.filter(m => m.role === "admin").length;
      $("#members").textContent = t(n === 1 ? "1 adulte dans la famille" : "{n} adultes dans la famille", { n })
        + t(a === 1 ? ", dont 1 administrateur." : a === 0 ? ", dont 0 administrateur." : ", dont {n} administrateurs.", { n: a });
    });
  }
  window.addEventListener("hashchange", showView);

  // ───────── Pouvoirs des personnages ─────────
  const FIST = '<svg class="fist" viewBox="0 0 96 84" aria-hidden="true"><defs><linearGradient id="skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f9d9b1"/><stop offset=".55" stop-color="#efbd89"/><stop offset="1" stop-color="#c9824b"/></linearGradient></defs>'
    + '<path d="M4 28 C14 20 30 14 46 13 C56 6 72 6 80 14 C92 16 95 30 90 38 C96 46 94 60 84 64 C82 74 68 80 54 76 C40 80 20 74 4 60 Z" fill="url(#skin)" stroke="#5a3520" stroke-width="3.5" stroke-linejoin="round"/>'
    + '<path d="M62 12 C66 22 66 30 62 38 M80 15 C84 24 84 32 80 38 M62 38 C70 40 80 40 90 38 M64 40 C68 48 68 56 64 64 M64 64 C72 66 78 66 84 64" fill="none" stroke="#5a3520" stroke-width="3" stroke-linecap="round"/>'
    + '<path d="M22 54 C34 44 48 44 58 52 C52 60 40 62 30 60" fill="#f3c796" stroke="#5a3520" stroke-width="3" stroke-linejoin="round"/>'
    + '<path d="M50 20 C58 18 66 18 72 20" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-linecap="round" fill="none"/></svg>';
  const pick = a => a[Math.floor(Math.random() * a.length)];
  // eslint-disable-next-line no-unsanitized/property -- relu : texte échappé par esc(), nombres, ou catalogue du site
  function overlay(cls, color, html) { const el = document.createElement("div"); el.className = cls; el.style.setProperty("--c", color); if (html != null) el.innerHTML = html; document.body.appendChild(el); return el; }
  function boxCenter(btn) { const r = btn.querySelector(".box").getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }
  function sparkBurst(cx, cy, icons, color, els) {
    for (let i = 0; i < 14; i++) {
      const s = overlay("spark", color); s.textContent = icons[i % icons.length]; s.style.left = cx + "px"; s.style.top = cy + "px"; els.push(s);
      const a = Math.PI * 2 * i / 14 + Math.random() * .4, dd = 60 + Math.random() * 70;
      if (s.animate) s.animate([{ transform: "translate(0,0) scale(.4)", opacity: 1 }, { transform: `translate(${Math.cos(a) * dd}px,${Math.sin(a) * dd}px) scale(1.2) rotate(${Math.random() * 360}deg)`, opacity: 0 }], { duration: 900 + Math.random() * 400, easing: "cubic-bezier(.1,.8,.3,1)", fill: "forwards" });
    }
  }
  function playPower(btn, kid) {
    if (reduceMotion()) return;
    const c = charOf(kid), { cx, cy } = boxCenter(btn), els = [];
    if (c.power === "arm") {
      const arm = overlay("arm", c.color, '<span class="speed s1"></span><span class="speed s2"></span><span class="speed s3"></span><span class="limb"></span>' + FIST);
      arm.style.top = cy + "px"; arm.style.setProperty("--w", Math.max(60, document.documentElement.clientWidth - cx - 24) + "px");
      const pow = overlay("pow", c.color); pow.textContent = pick(c.words); pow.style.left = cx + "px"; pow.style.top = (cy - 80) + "px";
      els.push(arm, pow);
      return setTimeout(() => els.forEach(x => x.remove()), 2500);
    }
    const sx = Math.min(innerWidth - 70, btn.getBoundingClientRect().right - 60), sy = cy - 70;
    if (c.power === "spell") {
      const wand = overlay("wand", c.color); wand.textContent = "🪄"; wand.style.left = sx + "px"; wand.style.top = sy + "px"; els.push(wand);
      const orb = overlay("orb", c.color); orb.style.left = "0"; orb.style.top = "0"; els.push(orb);
      if (orb.animate) orb.animate([{ transform: `translate(${sx + 8}px,${sy + 8}px) scale(.3)`, opacity: 0 }, { transform: `translate(${sx + 8}px,${sy + 8}px) scale(1)`, opacity: 1, offset: .3 }, { transform: `translate(${(sx + cx) / 2}px,${Math.min(sy, cy) - 60}px) scale(1.2)`, offset: .5 }, { transform: `translate(${cx}px,${cy}px) scale(1.6)`, opacity: 1, offset: .65 }, { transform: `translate(${cx}px,${cy}px) scale(3)`, opacity: 0 }], { duration: 1100, easing: "ease-in-out", fill: "forwards" });
    } else {
      const p = overlay("projectile", c.color); p.textContent = c.fly || c.icon; els.push(p);
      const fromX = innerWidth + 40, fromY = cy - 120;
      if (p.animate) p.animate([{ transform: `translate(${fromX}px,${fromY}px) rotate(0) scale(.8)` }, { transform: `translate(${(fromX + cx) / 2}px,${Math.min(fromY, cy) - 60}px) rotate(${c.spin ? 540 : -15}deg) scale(1.1)`, offset: .45 }, { transform: `translate(${cx}px,${cy}px) rotate(${c.spin ? 1080 : 0}deg) scale(1.3)`, offset: .7 }, { transform: `translate(${cx}px,${cy}px) scale(0)`, opacity: 0 }], { duration: 1100, easing: "cubic-bezier(.3,.6,.4,1)", fill: "forwards" });
    }
    setTimeout(() => sparkBurst(cx, cy, c.sparks || ["✨", "⭐"], c.color, els), 700);
    const w = overlay("spell", c.color); w.textContent = pick(c.words); w.style.left = Math.min(innerWidth - 80, cx + 60) + "px"; w.style.top = cy + "px"; els.push(w);
    setTimeout(() => els.forEach(x => x.remove()), 2100);
  }

  // ───────── Démarrage ─────────
  setAuthMode("login");
  sb.auth.getSession().then(({ data }) => { if (!S.recovering) void handleSession(data.session); });
})();
