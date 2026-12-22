// Test des écrans avec un faux Supabase (tests/ui/mock.js) :
// connexion, famille, enfant, points, super admin, et aucune injection de code exécutée.
// Lancement : node tests/ui/interface.mjs (depuis la racine du dépôt)
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { suivre, ecrire } from "./couverture.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const racine = process.cwd();
const serveur = createServer(async (req, res) => {
  const chemin = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
  if (chemin.startsWith("..")) { res.writeHead(403).end(); return; }
  try {
    let corps = await readFile(join(racine, chemin || "index.html"));
    if (chemin === "index.html" || chemin === "") {
      corps = corps.toString().replace(/<script src="https:\/\/cdn\.jsdelivr\.net[^>]*><\/script>/, '<script src="tests/ui/mock.js"></script>');
    }
    res.writeHead(200, { "content-type": TYPES[extname(chemin || ".html")] || "application/octet-stream" }).end(corps);
  } catch { res.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise(r => serveur.once("listening", r));
const U = `http://127.0.0.1:${serveur.address().port}/index.html`;

const echecs = [];
const verifier = (ok, quoi) => { console.log(`${ok ? "OK" : "ÉCHEC"} : ${quoi}`); if (!ok) echecs.push(quoi); };

// Traductions : chaque langue traduit tous les textes du site, avec les mêmes {valeurs}.
{
  const fenetre = {};
  for (const f of (await readdir(join(racine, "langues"))).filter(x => x.endsWith(".js")))
    runInNewContext(await readFile(join(racine, "langues", f), "utf8"), { window: fenetre });
  const langues = fenetre.LANGUES, codes = Object.keys(langues);
  verifier(["en", "es", "it", "de", "vi", "zh", "ja", "ar"].every(c => codes.includes(c)), "8 langues en plus du français : " + codes.join(", "));
  // Textes passés à t("…") dans app.js et textes fixes de index.html.
  const app = await readFile(join(racine, "app.js"), "utf8");
  const dansApp = [...app.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map(m => JSON.parse(`"${m[1]}"`));
  const valeurs = s => (s.match(/\{\w+\}/g) || []).sort().join();
  const ref = langues.en;
  for (const c of codes) {
    const L = langues[c], manque = [];
    for (const k of Object.keys(ref.textes)) if (!(k in L.textes) || valeurs(L.textes[k]) !== valeurs(k)) manque.push(k);
    for (const k of dansApp) if (!(k in L.textes)) manque.push(k);
    for (const k of Object.keys(ref.defauts)) if (!(k in L.defauts)) manque.push(k);
    for (const id of Object.keys(ref.personnages)) if (!(id in L.personnages) || L.personnages[id].words.length !== ref.personnages[id].words.length) manque.push(id);
    verifier(manque.length === 0 && L.mois.length === 12 && L.jours.length === 7, `${c} : tous les textes sont traduits` + (manque.length ? " (manque : " + [...new Set(manque)].slice(0, 5).join(" | ") + ")" : ""));
  }
}

const navigateur = await chromium.launch();
// Appareil réglé en français : le site s'affiche en français (la version anglaise est testée plus bas).
const p = await navigateur.newPage({ viewport: { width: 1000, height: 1300 }, locale: "fr-FR" });
const finP = await suivre(p);
const erreurs = [];
p.on("pageerror", e => erreurs.push(e.message));
p.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) erreurs.push(m.text()); });
await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
// Mesure d'audience : les images GoatCounter sont interceptées (rien ne part sur Internet) et relevées.
const comptages = [];
const mesure = (page, liste) => page.route(u => u.hostname.endsWith(".goatcounter.com"), r => { if (liste) liste.push(new URL(r.request().url())); return r.fulfill({ status: 204 }); });
await mesure(p, comptages);
const attendre = ms => p.waitForTimeout(ms);
const vue = async h => { await p.evaluate(x => (location.hash = x), h); await attendre(250); };

await p.goto(U); await attendre(300);
verifier(await p.isVisible("#auth"), "l'écran de connexion s'affiche d'abord");
await p.fill("#auth-email", "parent@exemple.test"); await p.fill("#auth-password", "motdepasse"); await p.click("#auth-submit"); await attendre(400);
verifier(await p.isVisible("#onboard"), "après connexion : créer ou rejoindre une famille");
await p.fill("#create-name", "Famille Test"); await p.click("#create-form button"); await attendre(600);
// Nouvelle famille : on arrive sur « Mes points » avec le guide de démarrage, prêt à écrire le prénom.
verifier(await p.isVisible("#guide") && await p.evaluate(() => location.hash) === "#points", "après la création de la famille, le guide de démarrage s'affiche sur « Mes points »");
verifier(await p.evaluate(() => document.activeElement && document.activeElement.id) === "guide-kid-name", "le curseur est déjà dans la case « Prénom » du guide");
verifier(await p.locator("#kids .empty").count() === 0 && await p.isHidden("#rules"), "pas de message vide ni de règles en double sous le guide");
await vue("#catalogue");
verifier(await p.isVisible("#shop-wallets .empty [data-add-kid]"), "sans enfant, les autres pages proposent « Ajouter un enfant »");
await p.click("#shop-wallets [data-add-kid]"); await attendre(250);
verifier(await p.evaluate(() => location.hash) === "#points" && await p.evaluate(() => document.activeElement.id) === "guide-kid-name", "le bouton « Ajouter un enfant » ramène au guide");
await p.click("#guide-kid-form button"); await attendre(200);
verifier(await p.isVisible("#guide-kid-err"), "le guide demande le prénom s'il est vide");
await p.fill("#guide-kid-name", "Enfant 1"); await p.click("#guide-kid-form button"); await attendre(300);
verifier(await p.evaluate(() => window.__db.children.some(c => c.name === "Enfant 1" && c.character === "pirate")), "le guide ajoute l'enfant avec un personnage");
verifier(await p.isHidden("#guide-kid-form") && (await p.textContent("#guide-kid-ok")).includes("Enfant 1") && await p.locator("#step-kid.done").count() === 1, "l'étape 1 du guide est cochée");
verifier(await p.locator("#kids .kid").count() === 1 && await p.isVisible("#rules"), "la carte de l'enfant apparaît sous le guide");
await p.click('[data-guide="missions"]'); await attendre(250);
verifier(await p.evaluate(() => location.hash) === "#admin" && await p.isVisible("#missions-card"), "« Voir les missions » ouvre les missions dans l'administration");
await vue("#points");
await p.click('[data-guide="rewards"]'); await attendre(250);
verifier(await p.isVisible("#rewards-card"), "« Voir les récompenses » ouvre les récompenses");
await vue("#points");
await p.click('[data-guide="try"]'); await attendre(200);
verifier(await p.locator("#guide .step.done").count() === 4 && await p.isVisible("#guide-done"), "les 4 étapes cochées : « tout est prêt »");
await p.click("#guide-hide"); await attendre(200);
verifier(await p.isHidden("#guide"), "le guide se masque");
await vue("#admin"); await p.click("#guide-show"); await attendre(250);
verifier(await p.isVisible("#guide") && await p.evaluate(() => location.hash) === "#points", "« Guide de démarrage » dans l'administration le fait revenir");
await p.click("#guide-hide"); await attendre(200);
await vue("#catalogue");
verifier(await p.locator("#shop-items .item").count() === 3, "une nouvelle famille a le catalogue de départ (3 récompenses)");
await vue("#admin");
verifier(await p.inputValue("#rate") === "8", "par défaut, le budget maximum est de 8 € par semaine et par enfant");
verifier((await p.textContent("#rate-info")).includes("98 points"), "avec les poids 2, 3, 2 et 3, le site calcule 98 points par semaine (environ 100)");
verifier((await p.textContent("#rate-info")).includes("0,08"), "8 € pour 98 points : 1 point vaut environ 0,08 €");
await p.fill("#rw-title", "Une glace"); await p.fill("#rw-price", "3"); await attendre(100);
verifier((await p.textContent("#rw-points")).includes("37 points"), "une récompense à 3 € vaut 37 points (3 € ÷ 0,08 €)");
await p.click("#reward-form button[type=submit]"); await attendre(400);
verifier(await p.evaluate(() => window.__db.rewards.some(r => r.title === "Une glace" && r.cost === 37)), "la récompense est enregistrée à 37 points");
verifier((await p.textContent("#admin-rewards")).includes("37 points (≈ 3,00"), "la liste montre les points et leur prix en euros");
await p.fill("#rate", "16"); await p.click("#rate-form button[type=submit]"); await attendre(400);
verifier((await p.textContent("#admin-rewards")).includes("18 points (≈ 3,00"), "budget doublé : la glace à 3 € passe à 18 points");
await vue("#catalogue");
verifier((await p.textContent("#shop-items")).includes("18 points"), "le catalogue des enfants suit le nouveau prix en points");
await vue("#admin");
await p.fill("#rate", "8"); await p.click("#rate-form button[type=submit]"); await attendre(400);
await vue("#points");
await p.click('[data-earn$="|t:0"]'); await attendre(300);
verifier((await p.textContent(".kid .total b")).trim() === "3", "« Chambre rangée » (poids 2) donne 3 points");
verifier(await p.isDisabled('[data-earn$="|t:0"]'), "« Chambre rangée » ne se donne qu'une fois par jour");
verifier(await p.locator('[data-earn*="|r:"]').count() === 0 && await p.isVisible('#kids .kid [data-item^="soir:"]'), "les missions du matin et du soir se cochent directement sur « Mes points »");
verifier(await p.locator('.tab[href="#a-faire"]').count() === 0, "plus d'onglet « À LA RECHERCHE DES POINTS » : tout est dans « Mes points »");
const cases = await p.locator('.kid [data-item^="soir:"]').count();
for (let i = 0; i < cases; i++) { await p.locator('.kid [data-item^="soir:"]:not(.done)').first().click(); await attendre(1200); }
await p.click('[data-bonus$="|soir"]'); await attendre(300);
verifier((await p.textContent(".kid .total b")).trim() === "7", "les missions du soir cochées (poids 3) donnent 4 points de plus");
verifier((await p.textContent("#kids .kid .history")).includes("Missions du soir"), "les points du soir apparaissent dans « Derniers points », sur la même carte");
await p.click('[data-unbonus$="|soir"]'); await attendre(200);
verifier(await p.isVisible('[data-unbonus$="|soir"].confirm'), "annuler les missions du soir demande une confirmation");
await p.click('[data-unbonus$="|soir"]'); await attendre(300);
verifier(await p.isVisible('[data-bonus$="|soir"]'), "après annulation, le bouton pour prendre les points revient");
verifier((await p.textContent(".kid .total b")).trim() === "3", "annuler les missions du soir retire les 4 points");
await vue("#a-faire");
verifier(await p.evaluate(() => location.hash) === "#points" && await p.isVisible('.view[data-view="points"]'), "l'ancienne adresse #a-faire ouvre « Mes points »");
verifier(await p.isHidden("#kid-filter"), "avec un seul enfant, pas de filtre");

// Semaines terminées : leurs points et leur résultat ne changent plus
await vue("#admin");
await p.fill("#kid-name", "Enfant 2"); await p.click('[data-char="pirate"]'); await p.click("#kid-submit"); await attendre(300);
await p.evaluate(() => {
  const db = window.__db, k = db.children.find(c => c.name === "Enfant 2"), d = new Date();
  d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 3);  // jeudi de la semaine dernière
  db.events.push({ id: "vieux", family_id: k.family_id, child_id: k.id, points: 6, label: "Chambre rangée", created_at: d.toISOString() });
});
await p.click("#reset-btn"); await attendre(100);
verifier((await p.textContent("#reset-btn")).includes("cette semaine"), "remettre à zéro demande une confirmation et parle de la semaine en cours");
await p.click("#reset-btn"); await attendre(400);
const k2 = await p.evaluate(() => window.__db.children.find(c => c.name === "Enfant 2").id);
await vue("#points");
verifier((await p.locator("#kids .kid .total b").nth(0).textContent()).trim() === "0", "la remise à zéro efface les points de la semaine en cours");
verifier((await p.locator("#kids .kid .total b").nth(1).textContent()).trim() === "6", "la remise à zéro garde les points des semaines terminées");
verifier(await p.isDisabled(`[data-undo="${k2}"]`) && (await p.textContent(`[data-undo="${k2}"]`)).includes("🔒"), "« Annuler le dernier » ne touche pas une semaine terminée");
// Filtre par enfant sur « Mes points »
verifier(await p.locator("#kid-filter .chip").count() === 3 && await p.getAttribute('#kid-filter [data-filter=""]', "aria-pressed") === "true", "avec deux enfants, le filtre propose « Tous » et chaque enfant");
await p.click(`#kid-filter [data-filter="${k2}"]`); await attendre(200);
verifier(await p.locator("#kids .kid").count() === 1 && (await p.textContent("#kids .kid .name")).includes("Enfant 2"), "choisir un enfant n'affiche que sa carte");
await vue("#catalogue"); await vue("#points");
verifier(await p.locator("#kids .kid").count() === 1 && await p.getAttribute(`#kid-filter [data-filter="${k2}"]`, "aria-pressed") === "true", "le filtre reste choisi en changeant de page");
await p.click('#kid-filter [data-filter=""]'); await attendre(200);
verifier(await p.locator("#kids .kid").count() === 2, "« Tous » affiche de nouveau tous les enfants");
await vue("#semaines");
verifier((await p.textContent("#wk-past")).includes("6 pts"), "les semaines terminées gardent leurs points");
verifier(!/objectif/i.test(await p.textContent("#app")), "plus d'objectif de la semaine nulle part");
await vue("#admin");
verifier(await p.locator("#kid-goal").count() === 0 && !(await p.textContent("#report thead")).includes("Objectif"), "plus de case ni de colonne « Objectif » dans l'administration");
// Imprimer les missions : une page A4 par enfant, avec la grille de la semaine
verifier(await p.evaluate(() => !!document.querySelector("#don-card").previousElementSibling.querySelector("#who-email")), "« Soutenir le site » vient juste après « Mon compte » dans l'administration");
await p.evaluate(() => { window.__imprime = 0; window.print = () => { window.__imprime++; }; });
verifier(await p.isVisible("#print-btn"), "avec des enfants, le bouton « Imprimer les missions » est dans l'administration");
verifier(await p.evaluate(() => document.querySelector('.view[data-view="admin"]').firstElementChild.id === "print-row"), "« Imprimer les missions » est tout en haut de l'administration");
await p.click("#print-btn"); await attendre(200);
verifier(await p.evaluate(() => window.__imprime) === 1, "le bouton ouvre l'impression");
verifier(await p.locator("#print-sheets .sheet").count() === 2, "une feuille par enfant");
verifier((await p.textContent("#print-sheets .sheet h1")).includes("Les missions de Enfant 1"), "chaque feuille porte le prénom de l'enfant");
verifier(await p.locator("#print-sheets .sheet").first().locator("thead .ps-day").count() === 7, "la grille a une colonne par jour, du lundi au dimanche");
verifier(await p.locator("#print-sheets .sheet").first().locator("tbody tr:not(.ps-sec)").count() === 5, "la grille reprend chaque mission de la famille (matin, soir et autres missions)");
const feuille = await p.textContent("#print-sheets .sheet");
verifier(feuille.includes("Chambre rangée") && feuille.includes("+3") && feuille.includes("Une glace"), "la feuille montre les points des missions et les récompenses");
verifier(await p.isHidden("#print-sheets"), "à l'écran, les feuilles restent cachées");
await p.emulateMedia({ media: "print" });
verifier(await p.isVisible("#print-sheets .sheet") && await p.isHidden(".wrap"), "à l'impression, seules les feuilles des enfants sortent");
await p.emulateMedia({ media: "screen" });
await p.evaluate(() => window.dispatchEvent(new Event("afterprint")));
verifier(await p.evaluate(() => !document.body.classList.contains("printing")), "après l'impression, la page redevient normale");
await vue("#points");
verifier(await p.isVisible("#print-btn-points"), "un parent administrateur peut aussi imprimer depuis « Mes points »");
await p.click("#print-btn-points"); await attendre(200);
verifier(await p.evaluate(() => window.__imprime) === 2, "le bouton de « Mes points » ouvre aussi l'impression");
await p.evaluate(() => window.dispatchEvent(new Event("afterprint")));
await vue("#points");

verifier(await p.isHidden("#super-btn") && await p.isHidden("#logout") && await p.isHidden("#logout-top"), "en haut, plus de boutons super admin, salon ni déconnexion pour un administrateur");
await vue("#admin");
verifier(await p.isVisible("#super-btn") && await p.isVisible("#salon-btn") && await p.isVisible("#logout"), "les boutons du compte sont dans l'onglet Administration");
await p.click("#super-btn"); await attendre(400);
verifier(await p.locator("#super-list tbody tr").count() === 2, "le super admin voit les 2 familles");
await p.click('[data-visit="fx"]'); await attendre(500);
verifier(await p.isVisible("#visit"), "le bandeau « mode super admin » s'affiche");
await vue("#admin");
verifier(await p.isHidden("#family-out") && await p.isHidden("#leave-top"), "en visite, le super admin ne peut ni quitter ni supprimer la famille");
for (const h of ["#points", "#a-faire", "#catalogue", "#semaines", "#admin"]) await vue(h);
await p.click("#visit-leave"); await attendre(500);
verifier((await p.textContent("#title")) === "Famille Test" && await p.isHidden("#visit"), "retour à sa propre famille");

// Statistiques du site (super admin) : des totaux seulement
await vue("#admin");
verifier(await p.isVisible("#stats-btn"), "le bouton « Statistiques » est dans l'administration du super admin");
await p.click("#stats-btn"); await attendre(400);
verifier(await p.isVisible("#stats") && await p.isHidden("#app") && await p.locator("#stats .stat-tile").count() === 4, "la page Statistiques affiche 4 chiffres");
verifier((await p.textContent("#stats-tiles")).includes("14") && (await p.textContent("#stats-tiles")).includes("familles inscrites"), "comptes créés et familles inscrites s'affichent");
verifier(await p.locator("#stats-days tbody tr").count() === 2, "seuls les jours avec des inscriptions sont listés");
await p.click("#stats-close"); await attendre(300);
verifier(await p.isVisible("#app"), "« Retour » ramène dans la famille");

await vue("#admin");
await p.click("#salon-btn"); await attendre(200);
verifier(await p.evaluate(() => document.body.classList.contains("salon")), "le mode salon s'allume");
await p.click("#salon-btn"); await attendre(200);
verifier(await p.evaluate(() => !document.body.classList.contains("salon")), "le mode salon s'éteint");

verifier(await p.isVisible("#don-card"), "le lien Ko-fi de config.js affiche le bouton « Soutenir le site »");

// Bouton de don : on change le lien Ko-fi de config.js pour cette page seulement.
async function pageDon(lien) {
  const q = await navigateur.newPage({ viewport: { width: 1000, height: 1300 }, locale: "fr-FR" });
  await suivre(q);
  await q.route(u => ["fonts.googleapis.com", "fonts.gstatic.com"].includes(u.hostname), r => r.abort());
  await mesure(q);
  await q.route(u => u.origin === new URL(U).origin && u.pathname === "/config.js", async r => {
    const corps = await readFile(join(racine, "config.js"), "utf8");
    await r.fulfill({ contentType: "text/javascript", body: corps.replace(/kofi:\s*"[^"]*"/, `kofi: ${JSON.stringify(lien)}`) });
  });
  await q.goto(U); await q.waitForTimeout(300);
  await q.fill("#auth-email", "parent@exemple.test"); await q.fill("#auth-password", "motdepasse"); await q.click("#auth-submit"); await q.waitForTimeout(400);
  await q.fill("#create-name", "Famille Don"); await q.click("#create-form button"); await q.waitForTimeout(600);
  await q.evaluate(() => (location.hash = "#admin")); await q.waitForTimeout(250);
  return q;
}
let q = await pageDon("https://ko-fi.com/essai_1");
verifier(await q.isVisible("#don-card"), "avec un lien Ko-fi, le bouton « Soutenir le site » s'affiche dans l'administration");
verifier(await q.getAttribute("#don-link", "href") === "https://ko-fi.com/essai_1", "le bouton mène à la page Ko-fi");
verifier(await q.getAttribute("#don-link", "rel") === "noopener noreferrer" && await q.getAttribute("#don-link", "target") === "_blank", "la page Ko-fi s'ouvre à part, sans accès au site");
await q.evaluate(() => (location.hash = "#points")); await q.waitForTimeout(250);
verifier(await q.isHidden("#don-card"), "la carte de don de l'administration n'est pas sur « Mes points »");
verifier(await q.isVisible("#don-pill") && await q.getAttribute("#don-pill", "href") === "https://ko-fi.com/essai_1", "« Soutenir Basile » est en haut de « Mes points » et mène à Ko-fi");
const boite = await q.locator("#don-pill").boundingBox();
verifier(boite && boite.x > 600, "« Soutenir Basile » est à droite");
const place = await q.evaluate(() => {
  const pill = document.querySelector("#don-pill").getBoundingClientRect(), tabs = document.querySelector(".tabs").getBoundingClientRect();
  return { enTete: !!document.querySelector("#don-pill").closest(".head"), auDessus: pill.bottom <= tabs.top };
});
verifier(place.enTete && place.auDessus, "« Soutenir Basile » est dans l'en-tête, au-dessus des onglets, sans chevaucher les cartes");
await q.evaluate(() => (location.hash = "#catalogue")); await q.waitForTimeout(250);
verifier(await q.isHidden("#don-pill"), "« Soutenir Basile » n'est que sur « Mes points »");
await q.close();
// Quitter / supprimer la famille : deux appuis, puis retour au choix « Créer » ou « Rejoindre »
q = await pageDon("");
verifier(await q.isVisible("#family-out") && await q.isHidden("#leave-top"), "l'administrateur quitte ou supprime la famille depuis l'administration");
await q.click("#delete-fam-btn"); await q.waitForTimeout(200);
verifier(await q.isVisible("#app") && (await q.textContent("#delete-fam-btn")).includes("Sûr"), "supprimer la famille demande une confirmation");
await q.click("#delete-fam-btn"); await q.waitForTimeout(600);
verifier(await q.isVisible("#onboard") && await q.evaluate(() => !window.__db.families.some(f => f.name === "Famille Don")), "après suppression, retour au choix créer ou rejoindre");
await q.fill("#create-name", "Famille Bis"); await q.click("#create-form button"); await q.waitForTimeout(600);
await q.evaluate(() => (location.hash = "#admin")); await q.waitForTimeout(250);
await q.click("#leave-btn"); await q.waitForTimeout(200); await q.click("#leave-btn"); await q.waitForTimeout(600);
verifier(await q.isVisible("#onboard"), "le seul adulte qui quitte la famille revient au choix créer ou rejoindre");
await q.close();
q = await pageDon("");
verifier(await q.isHidden("#don-card") && await q.isHidden("#don-pill"), "sans lien Ko-fi dans config.js, pas de bouton de don");
await q.close();
for (const mauvais of ["javascript:alert(1)", "https://ko-fi.com.exemple.test/x", "http://ko-fi.com/x"]) {
  q = await pageDon(mauvais);
  verifier(await q.isHidden("#don-card"), `un lien qui n'est pas une page Ko-fi est refusé (${mauvais})`);
  await q.close();
}

// Jours précédents : un mercredi, on remet des points oubliés le lundi.
{
  const j = await navigateur.newPage({ viewport: { width: 375, height: 800 }, locale: "fr-FR" });
  const finJ = await suivre(j);
  j.on("pageerror", x => erreurs.push(x.message));
  await j.route(u => ["fonts.googleapis.com", "fonts.gstatic.com"].includes(u.hostname), r => r.abort());
  await mesure(j);
  await j.clock.setFixedTime(new Date(2026, 11, 23, 15, 0));
  const pause = ms => j.waitForTimeout(ms), jour = d => `#day-chips [data-day="2026-12-${d}"]`;
  const evts = () => j.evaluate(() => window.__db.events.filter(x => x.family_id !== "fx").map(x => ({ label: x.label, points: x.points, jour: new Date(x.created_at).getDate() })));
  await j.goto(U); await pause(300);
  await j.fill("#auth-email", "parent@exemple.test"); await j.fill("#auth-password", "motdepasse"); await j.click("#auth-submit"); await pause(400);
  await j.fill("#create-name", "Famille Jours"); await j.click("#create-form button"); await pause(600);
    await j.fill("#guide-kid-name", "Enfant 1"); await j.click("#guide-kid-form button"); await pause(300); await j.click("#guide-hide");
  verifier(await j.isHidden("#day-pick"), "« Mes points » reste sur aujourd'hui, sans choix du jour");
  await j.click('[data-earn$="|t:0"]'); await pause(300);
  await j.click('.tab[href="#oublis"]'); await pause(300);
  verifier(await j.isVisible("#day-pick") && await j.locator("#day-chips .day-chip").count() === 2 && await j.getAttribute(jour(22), "aria-pressed") === "true", "l'onglet « Jours oubliés » propose lundi et mardi, et s'ouvre sur hier");
  verifier(await j.getAttribute('.tab[data-view="oubli"]', "aria-current") === "page" && await j.isHidden("#print-btn-points") && await j.isHidden("#don-pill"), "l'onglet est allumé, sans les boutons de « Mes points »");
  await j.click(jour(21)); await pause(300);
  verifier((await j.textContent("#today")).includes("lundi 21 décembre") && await j.getAttribute(jour(21), "aria-pressed") === "true", "toucher lundi ouvre lundi, et la page le dit");
  verifier(await j.isEnabled('[data-earn$="|t:0"]') && !(await j.textContent(".kid .history, .kid .hint")).includes("Chambre"), "une mission faite aujourd'hui reste à faire lundi");
  await j.click('[data-earn$="|t:0"]'); await pause(300);
  verifier((await evts()).filter(x => x.label === "Chambre rangée").map(x => x.jour).sort().join() === "21,23", "les points remis sont notés au lundi");
  verifier(await j.isDisabled('[data-earn$="|t:0"]') && (await j.textContent(".kid .total b")).trim() === "6", "la mission ne compte qu'une fois ce jour-là, et le total augmente");
  await j.click('.kid [data-item^="soir:"]'); await pause(1200);
  verifier(await j.evaluate(() => window.__db.checks.at(-1).day) === "2026-12-21", "les cases cochées sont notées au lundi");
  await j.click('[data-bonus$="|soir"]'); await pause(300);
  verifier((await j.textContent(".kid .given")).includes("points gagnés !") && (await evts()).at(-1).jour === 21, "les missions du soir de lundi donnent leurs points au lundi");
  await j.click("[data-undo]"); await pause(300);
  verifier((await evts()).map(x => x.label + x.jour).join() === "Chambre rangée23,Chambre rangée21", "« Annuler le dernier » enlève le dernier ajouté du jour choisi, pas ceux d'aujourd'hui");
  verifier(await j.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, "« Jours oubliés » tient sur un téléphone");
  await j.click('[data-bonus$="|soir"]'); await pause(300);
  await j.click('[data-unbonus$="|soir"]'); await pause(200); await j.click('[data-unbonus$="|soir"]'); await pause(300);
  verifier((await evts()).length === 2, "annuler les missions du soir de lundi marche aussi");
  await j.evaluate(() => { window.__sansSql = true; }); await j.click('[data-earn$="|t:1"]'); await pause(300);
  verifier((await j.textContent("#toast")).includes("pas encore prêts") && (await evts()).length === 2, "base pas à jour : un message clair, et aucun point noté au mauvais jour");
  await j.evaluate(() => { window.__sansSql = false; });
  await j.click('.tab[href="#points"]'); await pause(300);
  verifier((await j.textContent("#today")).startsWith("Aujourd'hui") && await j.locator('.kid [data-item^="soir:"].done').count() === 0, "revenir à « Mes points » remontre les cases d'aujourd'hui");
  await j.click('.tab[href="#oublis"]'); await pause(200); await j.click(jour(21)); await pause(300);
  await j.clock.setFixedTime(new Date(2026, 11, 24, 8, 0));
  await j.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await pause(600);
  verifier((await j.textContent("#today")).includes("mercredi 23") && await j.locator("#day-chips .day-chip").count() === 3, "le lendemain, l'onglet repart d'hier");
  await j.clock.setFixedTime(new Date(2026, 11, 28, 8, 0));
  await j.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await pause(600);
  verifier(await j.isVisible("#day-none") && await j.isHidden("#kids") && await j.isHidden("#rules"), "le lundi, l'onglet dit qu'il n'y a encore rien à rattraper");
  await finJ(); await j.close();
}

// Langue : par défaut celle de l'appareil, puis les drapeaux, et le choix reste sur l'appareil.
verifier(await p.evaluate(() => document.documentElement.lang) === "fr" && await p.getAttribute('[data-lang="fr"]', "aria-checked") === "true" && (await p.textContent("#lang-cur")).trim() === "FR", "appareil en français : site en français, 🇫🇷 FR choisi dans le menu");
verifier(await p.isHidden("#lang-menu") && await p.locator("#lang-menu [data-lang]").count() === 9, "le menu des langues est fermé et propose 9 langues");
await p.click("#lang-btn");
verifier(await p.isVisible("#lang-menu") && await p.getAttribute("#lang-btn", "aria-expanded") === "true" && await p.evaluate(() => document.activeElement.dataset.lang) === "fr", "le bouton ouvre le menu des langues, sur la langue choisie");
await p.keyboard.press("ArrowDown");
verifier(await p.evaluate(() => document.activeElement.dataset.lang) === "en", "les flèches du clavier passent d'une langue à l'autre");
await p.keyboard.press("Escape");
verifier(await p.isHidden("#lang-menu") && await p.evaluate(() => document.activeElement.id) === "lang-btn", "Échap ferme le menu");
await p.click("#lang-btn"); await p.click("h1");
verifier(await p.isHidden("#lang-menu"), "un clic ailleurs ferme le menu");
const ctxEn = await navigateur.newContext({ viewport: { width: 1000, height: 1300 }, locale: "en-US" });
const e = await ctxEn.newPage();
const finE = await suivre(e);
e.on("pageerror", x => erreurs.push(x.message));
await e.route(u => ["fonts.googleapis.com", "fonts.gstatic.com"].includes(u.hostname), r => r.abort());
await mesure(e);
await e.goto(U); await e.waitForTimeout(300);
verifier(await e.evaluate(() => document.documentElement.lang) === "en" && (await e.textContent("#auth-submit")).trim() === "Log in", "appareil en anglais : site en anglais par défaut");
await e.fill("#auth-email", "parent@exemple.test"); await e.fill("#auth-password", "motdepasse"); await e.click("#auth-submit"); await e.waitForTimeout(400);
await e.fill("#create-name", "The Smiths"); await e.click("#create-form button"); await e.waitForTimeout(600);
verifier((await e.textContent("#guide h2")).includes("Welcome") && (await e.textContent("#step-try")).includes("“My points”"), "le guide de démarrage est en anglais");
await e.evaluate(() => (location.hash = "#admin")); await e.waitForTimeout(250);
await e.fill("#kid-name", "Sam"); await e.click('[data-char="dragon"]'); await e.click("#kid-submit"); await e.waitForTimeout(300);
verifier((await e.textContent("#admin-kids")).includes("Little dragon"), "les personnages ont leur nom en anglais");
verifier((await e.textContent("#rate-info")).includes("€0.08"), "les sommes sont écrites à l'anglaise (€0.08)");
verifier((await e.inputValue("#m-matin-items")).startsWith("Get dressed"), "les missions de départ du site s'affichent en anglais");
await e.click("#missions-form > .btn"); await e.waitForTimeout(300);
verifier(await e.evaluate(() => window.__db.families.at(-1).settings.routines.matin.items[0]) === "M'habiller", "enregistrées depuis l'anglais, les missions de départ restent les mêmes dans la base");
await e.evaluate(() => (location.hash = "#points")); await e.waitForTimeout(250);
verifier((await e.textContent(".kid")).includes("Tidy bedroom") && (await e.textContent(".kid")).includes("Evening missions") && (await e.textContent("#kids h3")).includes("Other missions"), "page des points en anglais");
verifier((await e.textContent("#don-pill")).trim() === "💛 Support Basile", "« Soutenir Basile » est traduit en anglais");
await e.click('[data-earn$="|t:0"]'); await e.waitForTimeout(300);
verifier((await e.textContent(".kid .total b")).trim() === "3" && await e.isDisabled('[data-earn$="|t:0"]'), "en anglais, les points se gagnent pareil, une fois par jour");
await e.evaluate(() => (location.hash = "#catalogue")); await e.waitForTimeout(250);
verifier((await e.textContent("#shop-items")).includes("A big book"), "le catalogue de départ s'affiche en anglais");
for (const h of ["#a-faire", "#semaines", "#admin"]) { await e.evaluate(x => (location.hash = x), h); await e.waitForTimeout(250); }
// Aucun texte du site resté en français sur les pages en anglais (les textes des familles mis à part).
const francais = await e.evaluate(() => {
  const restes = [], mots = /\b(Ajouter|Enregistrer|enfants?|semaine|Annuler|récompense|famille|Gagner|aujourd'hui|Supprimer|Modifier|Pas encore|Mon compte|Se connecter|Rien)\b/i;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { const s = n.nodeValue.trim(); if (s && mots.test(s) && !/Smiths/.test(s)) restes.push(s); }
  document.querySelectorAll("[placeholder],[aria-label]").forEach(el => ["placeholder", "aria-label"].forEach(a => { const v = el.getAttribute(a); if (v && mots.test(v)) restes.push(v); }));
  return restes;
});
verifier(francais.length === 0, "aucun texte resté en français" + (francais.length ? " : " + francais.join(" | ") : ""));
// Les 7 autres langues : tout est traduit sur chaque page, rien ne déborde sur un téléphone, l'arabe s'écrit de droite à gauche.
const AUTRES = { es: "Mis puntos", it: "I miei punti", de: "Meine Punkte", vi: "Điểm của tôi", zh: "我的积分", ja: "わたしのポイント", ar: "نقاطي" };
for (const [code, mesPoints] of Object.entries(AUTRES)) {
  await e.click("#lang-btn"); await e.click(`#lang-menu [data-lang="${code}"]`); await e.waitForLoadState(); await e.waitForTimeout(600);
  // Le faux Supabase repart de zéro au rechargement : on se reconnecte, on recrée la famille et un enfant.
  await e.fill("#auth-email", "parent@exemple.test"); await e.fill("#auth-password", "motdepasse"); await e.click("#auth-submit"); await e.waitForTimeout(400);
  await e.fill("#create-name", "The Smiths"); await e.click("#create-form button"); await e.waitForTimeout(600);
  await e.evaluate(() => (location.hash = "#admin")); await e.waitForTimeout(250);
  await e.fill("#kid-name", "Sam"); await e.click('[data-char="pirate"]'); await e.click("#kid-submit"); await e.waitForTimeout(300);
  await e.evaluate(() => (location.hash = "#points")); await e.waitForTimeout(250);
  await e.click('[data-earn$="|t:0"]'); await e.waitForTimeout(300);
  const ok = await e.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir }));
  verifier(ok.lang.startsWith(code) && ok.dir === (code === "ar" ? "rtl" : "ltr"), `${code} : la page passe dans la langue choisie` + (code === "ar" ? ", de droite à gauche" : ""));
  verifier((await e.textContent('.tab[data-view="points"]')).includes(mesPoints) && (["es", "it", "de"].includes(code) || (await e.textContent('.tab[data-view="admin"] .ts')).trim() !== "Admin"), `${code} : les onglets sont traduits (${mesPoints})`);
  verifier(!/\bpoints?\b/.test(await e.textContent("#rules")), `${code} : les règles du jour disent « points » dans la langue choisie`);
  const restes = [];
  for (const h of ["#points", "#oublis", "#catalogue", "#semaines", "#admin"]) {
    await e.evaluate(x => (location.hash = x), h); await e.waitForTimeout(250);
    restes.push(...await e.evaluate(() => {
      const r = [], mots = /\b(Ajouter|Enregistrer|enfants?|semaine|Annuler|récompense|famille|Gagner|aujourd'hui|Supprimer|Modifier|Pas encore|Mon compte|Se connecter|Rien|points? gagnés|Missions? du)\b/i;
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) { const s = n.nodeValue.trim(); if (s && mots.test(s) && !/Smiths/.test(s) && !n.parentElement.closest("#lang-menu")) r.push(s); }
      document.querySelectorAll("[placeholder],[aria-label]").forEach(el => ["placeholder", "aria-label"].forEach(a => { const v = el.getAttribute(a); if (v && mots.test(v)) r.push(v); }));
      return r;
    }));
  }
  verifier(restes.length === 0, `${code} : aucun texte resté en français` + (restes.length ? " : " + [...new Set(restes)].join(" | ") : ""));
  await e.setViewportSize({ width: 375, height: 800 });
  for (const h of ["#points", "#oublis", "#catalogue", "#semaines", "#admin"]) {
    await e.evaluate(x => (location.hash = x), h); await e.waitForTimeout(200);
    const deborde = await e.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    verifier(deborde <= 1, `${code} ${h} : rien ne déborde sur un téléphone` + (deborde > 1 ? ` (${deborde} px de trop)` : ""));
  }
  await e.setViewportSize({ width: 1000, height: 1300 });
}
// La feuille à imprimer en arabe : de droite à gauche, la grille garde ses 7 jours.
await e.evaluate(() => { window.print = () => {}; location.hash = "#admin"; }); await e.waitForTimeout(250);
await e.click("#print-btn"); await e.waitForTimeout(200);
verifier((await e.textContent("#print-sheets .sheet h1")).includes("مهام") && await e.locator("#print-sheets .sheet").first().locator("thead .ps-day").count() === 7, "ar : la feuille à imprimer est en arabe, avec ses 7 jours");
await e.emulateMedia({ media: "print" });
verifier(await e.evaluate(() => getComputedStyle(document.querySelector("#print-sheets .ps-grid")).direction) === "rtl", "ar : la feuille à imprimer se lit de droite à gauche");
await e.emulateMedia({ media: "screen" });
await e.evaluate(() => window.dispatchEvent(new Event("afterprint")));
await e.click("#lang-btn"); await e.click('#lang-menu [data-lang="fr"]'); await e.waitForLoadState(); await e.waitForTimeout(600);
verifier(await e.evaluate(() => document.documentElement.lang) === "fr" && await e.evaluate(() => document.documentElement.dir) === "ltr" && (await e.textContent("#tab-admin")).includes("Administration"), "le menu remet le site en français, de gauche à droite");
await e.reload(); await e.waitForTimeout(600);
verifier(await e.evaluate(() => document.documentElement.lang) === "fr" && await e.evaluate(() => localStorage.getItem("points-lang")) === "fr", "le choix de la langue reste sur l'appareil, même si l'appareil est en anglais");
await finE(); await ctxEn.close();

// GoatCounter : chaque page vue est comptée une fois, avec son nom seulement.
const pagesComptees = comptages.map(u => u.searchParams.get("p"));
verifier(["/connexion", "/nouvelle-famille", "/mes-points", "/catalogue", "/semaines", "/administration", "/super-admin", "/statistiques"].every(x => pagesComptees.includes(x)),
  "GoatCounter compte les pages vues" + ` (${pagesComptees.join(", ")})`);
verifier(pagesComptees.every((x, i) => x !== pagesComptees[i - 1]), "une page n'est pas comptée deux fois de suite");
verifier(comptages.every(u => u.origin === "https://mercibasile.goatcounter.com" && u.pathname === "/count" && [...u.searchParams.keys()].every(k => ["p", "s", "rnd", "r"].includes(k))),
  "GoatCounter reçoit seulement le nom de la page, la largeur de l'écran et un nombre au hasard");
verifier(!comptages.some(u => /exemple|test|Enfant|Smiths|%40|@/i.test(u.search)), "ni e-mail, ni nom de famille, ni prénom n'est envoyé à GoatCounter");

verifier(await p.evaluate(() => window.__xss) === undefined, "aucun texte piégé n'a exécuté de code");
verifier(await p.locator("img").count() === 0, "aucune balise injectée dans la page");
await p.evaluate(() => (location.hash = "#points")); await p.waitForTimeout(250);
verifier(await p.evaluate(() => !document.querySelector("[data-style]")), "tous les styles des cartes sont posés par JavaScript (la CSP refuse les attributs style)");
verifier(await p.evaluate(() => document.querySelectorAll(".kid").length > 0 && [...document.querySelectorAll(".kid")].every(k => k.style.getPropertyValue("--c"))), "chaque carte d'enfant a la couleur de son personnage");
verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));

await finP();
for (const ligne of await ecrire()) console.log(`Couverture : ${ligne}`);
await navigateur.close(); serveur.close();
if (echecs.length) { console.log(`::error title=Interface::${echecs.join(" ; ")}`); process.exit(1); }
