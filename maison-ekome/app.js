import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, updateDoc, addDoc, deleteDoc, getDoc, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

/* ---------- réglages ---------- */
const FOYER = "foyers/ekome";
const BUDGET = 500;
const CATS = ["Petit-déjeuner", "Repas", "Frais et fruits", "Goûters et boissons", "Bébé et hygiène", "Maison"];

/* Produits, repas et tâches de départ (modifiables ensuite dans l'appli). */
const DEFAULT_STOCK = [
  ["lait", "Lait demi-écrémé", 0, 6, 2, 6], ["mie", "Pain de mie", 0, 1, 1, 2], ["brioche", "Pain brioché", 0, 1, 1, 2],
  ["tartiner", "Pâte à tartiner au chocolat", 0, 1, 1, 2], ["cereales", "Céréales", 0, 1, 0, 1],
  ["pates", "Pâtes", 1, 3, 2, 4], ["riz", "Riz", 1, 2, 1, 3], ["poulet", "Poulet", 1, 2, 1, 3], ["steak", "Steak haché", 1, 2, 1, 4],
  ["cordons", "Cordons bleus", 1, 1, 1, 2], ["manioc", "Manioc", 1, 1, 1, 2], ["plantain", "Banane plantain", 1, 3, 1, 4],
  ["soupe", "Soupe pour le petit", 1, 2, 1, 4],
  ["yaourts", "Yaourts", 2, 8, 4, 12], ["pommes", "Pommes", 2, 6, 3, 8], ["bananes", "Bananes", 2, 6, 3, 8], ["saison", "Fruits de saison", 2, 3, 1, 4],
  ["eau", "Eau plate (pack)", 3, 2, 1, 3], ["gateaux", "Petits gâteaux et cookies", 3, 2, 1, 3], ["compotes", "Compotes", 3, 6, 3, 12],
  ["couches", "Couches", 4, 1, 1, 2], ["gel", "Gel douche", 4, 1, 1, 2], ["shampoing", "Shampoing", 4, 1, 1, 2],
  ["papier", "Papier toilette", 5, 6, 4, 12], ["vaisselle", "Liquide vaisselle", 5, 1, 1, 2], ["lessive", "Lessive", 5, 1, 1, 2], ["sacs", "Sacs poubelle", 5, 2, 1, 4]
];
const DEFAULT_MEALS = [
  ["poulet-riz", "Poulet, riz et légumes", ["poulet", "riz"]],
  ["bolognaise", "Pâtes bolognaise", ["pates", "steak"]],
  ["poulet-manioc", "Poulet, manioc et banane plantain", ["poulet", "manioc", "plantain"]],
  ["cordons", "Cordons bleus et purée", ["cordons"]],
  ["steak-plantain", "Steak haché et banane plantain", ["steak", "plantain"]],
  ["soupe", "Soupe du soir pour le petit", ["soupe"]]
];

/* ---------- outils ---------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = () => ymd(new Date());
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const nextWeekday = (dow) => { const d = new Date(); d.setHours(12); while (d.getDay() !== dow) d.setDate(d.getDate() + 1); return ymd(d); };
const fmtDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const euro = (n) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const isLow = (i) => (i.qty ?? 0) <= (i.min ?? 0);

const S = { stock: [], tasks: [], meals: [], tickets: [], ready: false, tab: "stock", screen: "loading", user: null };
try { const t = localStorage.getItem("maison-tab"); if (t) S.tab = t; } catch (e) {}

let toastTimer;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600); }

function byOrder(a, b) { return (CATS.indexOf(a.cat) - CATS.indexOf(b.cat)) || ((a.order ?? 999) - (b.order ?? 999)) || String(a.name).localeCompare(b.name, "fr"); }
const coursesList = () => S.stock.filter((i) => isLow(i) || i.added).sort(byOrder);
const item = (id) => S.stock.find((i) => i.id === id);

/* ---------- Firebase ---------- */
const configured = firebaseConfig && firebaseConfig.apiKey && firebaseConfig.apiKey !== "A_REMPLACER";
let auth = null, db = null, unsubs = [];
if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  auth.languageCode = "fr";
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
  catch (e) { db = initializeFirestore(app, {}); }
}
const col = (name) => collection(db, FOYER + "/" + name);
const ref = (name, id) => doc(db, FOYER + "/" + name + "/" + id);

async function write(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); }
  catch (e) { console.error(e); toast(e && e.code === "permission-denied" ? "Ce compte n'a pas le droit de modifier." : "Ça n'a pas été enregistré. Réessayez."); }
}

async function seedIfNeeded() {
  const foyer = doc(db, FOYER);
  const snap = await getDoc(foyer);
  if (snap.exists() && snap.data().seeded) return;
  const b = writeBatch(db);
  DEFAULT_STOCK.forEach(([id, name, cat, qty, min, target], i) => b.set(ref("stock", id), { name, cat: CATS[cat], qty, min, target, order: i, added: false, checked: false }));
  DEFAULT_MEALS.forEach(([id, name, items], i) => b.set(ref("meals", id), { name, items, order: i }));
  b.set(ref("tasks", "menage"), { name: "Ménage de la maison", freq: "Chaque mercredi", every: 7, next: nextWeekday(3) });
  b.set(ref("tasks", "poubelles"), { name: "Sortir les poubelles", freq: "Tous les 3 jours", every: 3, next: today(), link: "sacs" });
  b.set(ref("tasks", "draps"), { name: "Changer les draps", freq: "Un samedi sur deux", every: 14, next: nextWeekday(6) });
  b.set(ref("tasks", "serviettes"), { name: "Changer les serviettes", freq: "Chaque samedi", every: 7, next: nextWeekday(6) });
  b.set(foyer, { seeded: true, createdAt: today() });
  await b.commit();
}

async function startData(user) {
  S.user = user; S.screen = "loading"; render();
  try { await seedIfNeeded(); }
  catch (e) {
    console.error(e);
    S.screen = e && e.code === "permission-denied" ? "denied" : "error"; render(); return;
  }
  S.screen = "app";
  const pending = new Set(["stock", "tasks", "meals", "tickets"]);
  for (const name of [...pending]) {
    unsubs.push(onSnapshot(col(name), (snap) => {
      S[name] = snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
      pending.delete(name); if (!pending.size) S.ready = true;
      render();
    }, (e) => {
      console.error(e);
      if (e.code === "permission-denied") { S.screen = "denied"; }
      pending.delete(name); if (!pending.size) S.ready = true; render();
    }));
  }
  render();
}

function stopData() { unsubs.forEach((u) => u()); unsubs = []; Object.assign(S, { stock: [], tasks: [], meals: [], tickets: [], ready: false }); }

async function login() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (e && (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment")) { await signInWithRedirect(auth, provider); return; }
    if (e && e.code === "auth/popup-closed-by-user") return;
    console.error(e);
    toast(e && e.code === "auth/unauthorized-domain" ? "Adresse du site non autorisée dans Firebase (voir le guide, étape 4)." : "Connexion impossible. Réessayez.");
  }
}

/* ---------- écrans ---------- */
const GOOGLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>';

function emptyBox(t, s, extra) { return '<div class="empty"><strong>' + esc(t) + '</strong><span class="meta">' + esc(s) + "</span>" + (extra || "") + "</div>"; }

function viewStock() {
  let html = "";
  for (const cat of CATS) {
    const items = S.stock.filter((i) => i.cat === cat).sort(byOrder);
    if (!items.length) continue;
    html += "<section><h2>" + esc(cat) + '</h2><div class="list">';
    for (const i of items) {
      html += '<div class="row"><div class="grow"><span class="name">' + esc(i.name) + "</span>"
        + (isLow(i) ? '<span class="badge">À racheter</span>' : '<span class="meta">Minimum : ' + esc(i.min) + "</span>")
        + '</div><button type="button" class="step" data-act="dec" data-id="' + esc(i.id) + '" aria-label="Retirer : ' + esc(i.name) + '">−</button>'
        + '<span class="qty">' + esc(i.qty ?? 0) + "</span>"
        + '<button type="button" class="step plus" data-act="inc" data-id="' + esc(i.id) + '" aria-label="Ajouter : ' + esc(i.name) + '">+</button></div>';
    }
    html += "</div></section>";
  }
  if (!html) html = emptyBox("Aucun produit", "Ajoutez votre premier produit avec le formulaire ci-dessous.");
  return html + '<section><h2>Nouveau produit</h2><form class="card form" id="f-product">'
    + '<label class="full" for="p-name">Nom<input id="p-name" name="name" required maxlength="60" autocomplete="off" placeholder="Ex. huile de palme"></label>'
    + '<label for="p-cat">Rayon<select id="p-cat" name="cat">' + CATS.map((c) => "<option>" + esc(c) + "</option>").join("") + "</select></label>"
    + '<label for="p-min">Minimum<input id="p-min" name="min" type="number" inputmode="numeric" min="0" value="1"></label>'
    + '<button class="btn primary full" type="submit">Ajouter au stock</button></form></section>';
}

function monthTickets() { const m = today().slice(0, 7); return S.tickets.filter((t) => String(t.date).startsWith(m)).sort((a, b) => String(b.date).localeCompare(a.date)); }

function viewCourses() {
  const list = coursesList();
  const tickets = monthTickets();
  const spent = tickets.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const pct = Math.min(100, Math.round(spent / BUDGET * 100));
  let html = '<div class="budget"><div class="line"><span class="small">Dépensé ce mois-ci</span><span class="small">Budget ' + euro(BUDGET) + "</span></div>"
    + '<div class="line"><span class="big">' + euro(spent) + '</span><span class="small">' + (spent <= BUDGET ? "Reste " + euro(BUDGET - spent) : "Dépassé de " + euro(spent - BUDGET)) + "</span></div>"
    + '<div class="bar" role="img" aria-label="' + pct + ' % du budget utilisé"><span style="width:' + pct + '%"></span></div></div>';
  if (list.length) {
    html += '<section><h2>À acheter</h2><div class="list">';
    for (const i of list) {
      html += '<label class="check' + (i.checked ? " done" : "") + '"><input type="checkbox" data-act="check" data-id="' + esc(i.id) + '"' + (i.checked ? " checked" : "") + ">"
        + '<span class="grow"><span class="name">' + esc(i.name) + '</span><span class="meta">' + (isLow(i) ? "Stock bas · reste " + esc(i.qty ?? 0) : "Ajouté pour un repas") + "</span></span></label>";
    }
    const n = list.filter((i) => i.checked).length;
    html += '</div></section><button type="button" class="btn solid" data-act="finish"' + (n ? "" : " disabled") + ">Courses faites : remettre " + n + " article" + (n > 1 ? "s" : "") + " en stock</button>";
  } else {
    html += emptyBox("Rien à acheter", "Tout est en stock. Les produits arrivent ici quand ils atteignent leur minimum.");
  }
  html += '<section><h2>Tickets de caisse</h2><form class="card form" id="f-ticket">'
    + '<label for="t-amount">Montant (€)<input id="t-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" pattern="[0-9]+([,.][0-9]{1,2})?" required placeholder="0,00"></label>'
    + '<label for="t-store">Magasin<select id="t-store" name="store"><option>Super U</option><option>Lidl</option><option>Autre</option></select></label>'
    + '<label class="full" for="t-date">Date<input id="t-date" name="date" type="date" value="' + today() + '" required></label>'
    + '<button class="btn primary full" type="submit">Ajouter le ticket</button></form>';
  if (tickets.length) {
    html += '<div class="list">' + tickets.map((t) => '<div class="row"><div class="grow"><span class="name">' + euro(Number(t.amount) || 0) + " · " + esc(t.store) + '</span><span class="meta">' + esc(fmtDate(t.date)) + (t.by ? " · " + esc(t.by) : "") + "</span></div>"
      + '<button type="button" class="btn ghost" data-act="del-ticket" data-id="' + esc(t.id) + '" aria-label="Supprimer le ticket ' + esc(t.store) + '">Supprimer</button></div>').join("") + "</div>";
  } else {
    html += '<p class="note">Aucun ticket ce mois-ci. Notez le montant après chaque passage en caisse.</p>';
  }
  return html + "</section>";
}

function viewRepas() {
  if (!S.meals.length) return emptyBox("Aucun modèle de repas", "Les modèles de repas apparaîtront ici.");
  return S.meals.slice().sort((a, b) => (a.order ?? 99) - (b.order ?? 99)).map((m) => {
    const ids = (m.items || []).filter(item);
    const done = ids.length && ids.every((id) => { const it = item(id); return it.added || isLow(it); });
    return '<article class="card"><div class="grow"><h3>' + esc(m.name) + '</h3><p class="meta">' + ids.map((id) => esc(item(id).name)).join(" · ") + "</p></div>"
      + (done ? '<p class="meta" style="font-weight:700">Ingrédients déjà sur la liste</p>'
              : '<button type="button" class="btn" data-act="meal" data-id="' + esc(m.id) + '">Ajouter à la liste de courses</button>') + "</article>";
  }).join("");
}

function sortedTasks() { return S.tasks.slice().sort((a, b) => String(a.next).localeCompare(b.next)); }

function viewMaison() {
  const t0 = today();
  let html = S.tasks.length ? sortedTasks().map((t) => {
    const late = t.next < t0, isToday = t.next === t0;
    const link = t.link && item(t.link);
    return '<article class="card"><div class="grow"><h3>' + esc(t.name) + "</h3>"
      + '<p class="meta">' + esc(t.freq) + " · rappel aussi dans Google Agenda</p>"
      + '<p class="when' + (late ? " late" : "") + '">' + (late ? "En retard, prévu " : isToday ? "Aujourd'hui, " : "Prochaine fois : ") + esc(fmtDate(t.next)) + "</p>"
      + (link ? '<p class="meta">Retire 1 du stock : ' + esc(link.name) + " (reste " + esc(link.qty ?? 0) + ")</p>" : "")
      + (t.lastBy ? '<p class="meta">Dernière fois par ' + esc(t.lastBy) + "</p>" : "")
      + '</div><button type="button" class="btn" data-act="task" data-id="' + esc(t.id) + '">C\'est fait</button></article>';
  }).join("") : emptyBox("Aucune tâche", "Les tâches de la maison apparaîtront ici.");
  const who = S.user ? (S.user.displayName || S.user.email || "") : "";
  return html + '<div class="row" style="border:none;padding-inline:4px"><span class="meta grow">Connecté : ' + esc(who) + '</span><button type="button" class="btn ghost" data-act="logout">Se déconnecter</button></div>';
}

function render() {
  const nav = $("nav");
  const setHead = (title, sub) => { $("title").textContent = title; $("subtitle").textContent = sub; };
  if (!configured) {
    nav.hidden = true; setHead("Presque prête", "Il reste à relier l'appli à Firebase.");
    $("view").innerHTML = emptyBox("Configuration manquante", "Remplissez le fichier firebase-config.js avec les informations de votre projet Firebase (voir le guide).");
    return;
  }
  if (S.screen === "login") {
    nav.hidden = true; setHead("Bienvenue", "Stock, courses, budget, repas et tâches de la maison.");
    $("view").innerHTML = emptyBox("Connectez-vous", "Utilisez votre compte Google. Seuls les comptes de la famille ont accès.",
      '<button type="button" class="btn primary google" data-act="login">' + GOOGLE_ICON + "Se connecter avec Google</button>");
    return;
  }
  if (S.screen === "denied") {
    nav.hidden = true; setHead("Accès refusé", S.user ? S.user.email : "");
    $("view").innerHTML = emptyBox("Ce compte n'a pas accès", "Connectez-vous avec un compte de la famille, ou demandez à Adrien d'ajouter cette adresse.",
      '<button type="button" class="btn" data-act="logout">Changer de compte</button>');
    return;
  }
  if (S.screen === "error") {
    nav.hidden = true; setHead("Connexion impossible", "Vérifiez votre connexion Internet.");
    $("view").innerHTML = emptyBox("La base de données ne répond pas", "Réessayez dans un instant.", '<button type="button" class="btn" data-act="reload">Réessayer</button>');
    return;
  }
  if (S.screen === "loading" || !S.ready) {
    nav.hidden = true; setHead("Maison", "Chargement de la maison…");
    $("view").innerHTML = emptyBox("Chargement", "Vos produits, tâches et dépenses arrivent.");
    return;
  }
  nav.hidden = false;
  const n = coursesList().length;
  $("tab-courses-label").textContent = n ? "Courses (" + n + ")" : "Courses";
  document.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === S.tab ? "page" : "false"));
  const titles = { stock: "Stock", courses: "Courses", repas: "Repas", maison: "Maison" };
  let sub = "";
  if (S.tab === "stock") sub = "Appuyez sur moins quand un produit est entamé ou fini.";
  else if (S.tab === "courses") { const left = coursesList().filter((i) => !i.checked).length; sub = n ? left + " article" + (left > 1 ? "s" : "") + " à prendre sur " + n + " · Super U, Lidl" : "La liste est vide."; }
  else if (S.tab === "repas") sub = "Un appui ajoute tous les ingrédients à la liste.";
  else { const next = sortedTasks()[0]; sub = next ? "Prochaine tâche : " + next.name.toLowerCase() + ", " + fmtDate(next.next) : ""; }
  setHead(titles[S.tab] || "Maison", sub);

  const keep = document.activeElement && document.activeElement.id;
  const draft = {};
  document.querySelectorAll("#view input, #view select").forEach((el) => { if (el.id && el.type !== "checkbox") draft[el.id] = el.value; });
  const views = { stock: viewStock, courses: viewCourses, repas: viewRepas, maison: viewMaison };
  $("view").innerHTML = (views[S.tab] || viewStock)();
  for (const id in draft) { const el = $(id); if (el) el.value = draft[id]; }
  if (keep && $(keep)) $(keep).focus();
}

/* ---------- actions ---------- */
$("nav").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]"); if (!b) return;
  S.tab = b.dataset.tab; try { localStorage.setItem("maison-tab", S.tab); } catch (err) {}
  render(); window.scrollTo(0, 0);
});

const firstName = () => (S.user && (S.user.displayName || "").split(" ")[0]) || "";

$("view").addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (!b || b.tagName === "INPUT") return;
  const id = b.dataset.id, act = b.dataset.act;
  if (act === "login") login();
  else if (act === "logout") signOut(auth);
  else if (act === "reload") location.reload();
  else if (act === "dec" || act === "inc") {
    const i = item(id); if (!i) return;
    write(() => updateDoc(ref("stock", id), { qty: Math.max(0, (i.qty ?? 0) + (act === "inc" ? 1 : -1)) }));
  } else if (act === "finish") {
    const done = coursesList().filter((i) => i.checked);
    write(async () => {
      const b2 = writeBatch(db);
      done.forEach((i) => b2.update(ref("stock", i.id), { qty: Math.max(i.qty ?? 0, i.target ?? (i.min ?? 0) + 1), checked: false, added: false }));
      await b2.commit();
    }, "Remis en stock");
  } else if (act === "meal") {
    const m = S.meals.find((x) => x.id === id); if (!m) return;
    write(async () => {
      const b2 = writeBatch(db);
      (m.items || []).filter(item).forEach((sid) => b2.update(ref("stock", sid), { added: true }));
      await b2.commit();
    }, "Ajouté à la liste de courses");
  } else if (act === "task") {
    const t = S.tasks.find((x) => x.id === id); if (!t) return;
    write(async () => {
      const b2 = writeBatch(db);
      b2.update(ref("tasks", id), { next: addDays(today(), t.every || 7), last: today(), lastBy: firstName() });
      const l = t.link && item(t.link);
      if (l) b2.update(ref("stock", l.id), { qty: Math.max(0, (l.qty ?? 0) - 1) });
      await b2.commit();
    }, "C'est noté, merci !");
  } else if (act === "del-ticket") {
    write(() => deleteDoc(ref("tickets", id)), "Ticket supprimé");
  }
});

$("view").addEventListener("change", (e) => {
  const c = e.target; if (c.dataset.act !== "check") return;
  write(() => updateDoc(ref("stock", c.dataset.id), { checked: c.checked }));
});

$("view").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target, fd = new FormData(f);
  if (f.id === "f-ticket") {
    const amount = Math.round(parseFloat(String(fd.get("amount")).replace(",", ".")) * 100) / 100;
    if (!(amount > 0)) { toast("Indiquez un montant supérieur à zéro."); return; }
    write(async () => {
      await addDoc(col("tickets"), { amount, store: String(fd.get("store")), date: String(fd.get("date") || today()), by: firstName() });
      f.reset(); const d = $("t-date"); if (d) d.value = today();
    }, "Ticket ajouté");
  } else if (f.id === "f-product") {
    const name = String(fd.get("name") || "").trim(); if (!name) return;
    const min = Math.max(0, parseInt(fd.get("min"), 10) || 0);
    write(async () => {
      await addDoc(col("stock"), { name, cat: String(fd.get("cat")), qty: 0, min, target: min + 2, order: 999, added: false, checked: false });
      f.reset();
    }, name + " ajouté au stock");
  }
});

/* ---------- démarrage ---------- */
render();
if (configured) {
  getRedirectResult(auth).catch((e) => { if (e && e.code === "auth/unauthorized-domain") toast("Adresse du site non autorisée dans Firebase (voir le guide, étape 4)."); });
  onAuthStateChanged(auth, (user) => {
    stopData();
    if (user) startData(user);
    else { S.user = null; S.screen = "login"; render(); }
  });
}
