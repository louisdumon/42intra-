// ==UserScript==
// @name         42monkey
// @namespace    42monkey
// @version      1.4.1
// @description  Masque des blocs de l'accueil de l'intra 42 et ajoute présence et ratio de reviews.
// @updateURL    https://raw.githubusercontent.com/louisdumon/42intra-/main/42monkey.user.js
// @downloadURL  https://raw.githubusercontent.com/louisdumon/42intra-/main/42monkey.user.js
// @match        https://intra.42.tech/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
"use strict";

const STORAGE_KEY = "42monkey-hidden";
const GOAL_KEY = "42monkey-weekly-goal"; // heures par semaine, 0 = désactivé
const SCRIPT_URL = "https://raw.githubusercontent.com/louisdumon/42intra-/main/42monkey.user.js";
const VERSION = GM_info.script.version;
const BLOCKS = {
  todo: "Action required",
  wins: "Wins",
  "coming-up": "Coming up",
  suggestions: "Suggestions",
  wip: "In progress",
  hero: "Bannière d'accueil",
};
const MODULES = {
  presence: "Présence",
  reviews: "Ratio de reviews",
};

const CSS_TEXT = `
/* data-mk-hide est posé sur <html> par applyHidden() */
html[data-mk-hide~="coming-up"] [data-tour="home-coming-up"],
html[data-mk-hide~="suggestions"] [data-tour="home-suggestions"],
html[data-mk-hide~="wip"] [data-tour="home-wip"],
html[data-mk-hide~="todo"] [data-tour="home-todo"],
html[data-mk-hide~="wins"] [data-tour="home-wins"],
html[data-mk-hide~="presence"] #mk-presence,
html[data-mk-hide~="reviews"] #mk-reviews,
html[data-mk-hide~="left-column"] div:has(> [data-tour="home-wip"]),
html[data-mk-hide~="right-column"] div:has(> [data-tour="home-wins"]),
/* Bannière : le plus grand conteneur de la planète qui ne contient pas les autres blocs */
html[data-mk-hide~="hero"] #root:has([data-tour="home-wins"])
  div:has([data-tour="home-planet"]):not(:has([data-tour="home-wins"])) {
  display: none !important;
}

/* Une colonne vide laisse toute la largeur à l'autre */
html:is([data-mk-hide~="left-column"], [data-mk-hide~="right-column"])
  div:has(> div > [data-tour="home-wins"]) {
  grid-template-columns: minmax(0, 1fr) !important;
}

.mk-module { display: flex; flex-direction: column; gap: 1rem; width: 100%; }
.mk-module p { margin: 0; }
.mk-module .mk-title { margin: 0; font-size: 1rem; font-weight: 700; }
.mk-module .mk-card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 1rem;
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: var(--radius-card, 8px);
  background: color-mix(in srgb, currentColor 4%, transparent);
  font-size: 0.875rem;
}
.mk-module .mk-body { display: flex; flex-direction: column; gap: 0.25rem; }
.mk-module .mk-bar {
  height: 8px;
  margin: 0.25rem 0;
  overflow: hidden;
  border-radius: 4px;
  background: color-mix(in srgb, currentColor 15%, transparent);
}
.mk-module .mk-bar > div { height: 100%; border-radius: 4px; background: #6388e3; }
.mk-module .mk-goal { margin-top: 0.5rem; font-size: 0.75rem; }
.mk-module .mk-goal summary { list-style: none; cursor: pointer; }
.mk-module .mk-goal label { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.5rem; }
.mk-module .mk-goal input {
  width: 5rem;
  padding: 0.25rem 0.5rem;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 4px;
  background: transparent;
  color: inherit;
}
.mk-module .mk-muted { opacity: 0.65; }
.mk-module .mk-total { font-size: 2rem; font-weight: 700; line-height: 1.2; }

#mk-settings { position: fixed; right: 16px; bottom: 16px; z-index: 50; color: #fff; font-size: 14px; }
html:not(:has([data-tour="home-wins"])) #mk-settings { display: none; }
#mk-settings summary {
  width: 36px;
  margin-left: auto;
  border: 1px solid #ffffff26;
  border-radius: 50%;
  background: #0a1e41;
  font-size: 18px;
  line-height: 34px;
  text-align: center;
  list-style: none;
  cursor: pointer;
}
#mk-settings .mk-panel {
  position: absolute;
  right: 0;
  bottom: 44px;
  width: max-content;
  padding: 10px 14px;
  border: 1px solid #ffffff26;
  border-radius: 8px;
  background: #0a1e41;
}
#mk-settings label { display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: pointer; }
#mk-settings hr { margin: 8px 0; border: 0; border-top: 1px solid #ffffff40; }
#mk-settings .mk-update {
  display: block;
  margin-top: 8px;
  padding: 6px 10px;
  border: 1px solid #ffffff26;
  border-radius: 4px;
  color: inherit;
  text-align: center;
  text-decoration: none;
}
#mk-settings .mk-available { background: #6388e3; font-weight: 700; }
#mk-settings input { margin: 0; accent-color: #6388e3; }
`;

const ATTENDANCE_URL = "https://groxy.prod.42.tech/chronos2/learners/attendances/me";
const REVIEWS_URL = "https://groxy.prod.42.tech/adventure/student/me/reviews/done";
const CURSUS_START = Date.parse("2026-11-09T00:00:00+01:00"); // les reviews d'avant (piscine) sont ignorées
const REFRESH_MS = 5 * 60 * 1000;
const LEFT = ["coming-up", "suggestions", "wip"];
const RIGHT = ["presence", "reviews", "todo", "wins"];

// --- Blocs masqués -------------------------------------------------------

function applyHidden(hidden) {
  const tokens = [...hidden];
  if (LEFT.every((b) => hidden.includes(b))) tokens.push("left-column");
  if (RIGHT.every((b) => hidden.includes(b))) tokens.push("right-column");
  document.documentElement.setAttribute("data-mk-hide", tokens.join(" "));
}

function loadHidden() {
  try {
    const hidden = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(hidden) ? hidden : [];
  } catch {
    return [];
  }
}

// --- Modules -------------------------------------------------------------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

async function fetchJson(url) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// load() récupère les données, render(data) renvoie les éléments à afficher dans la carte.
function createModule(name, load, render) {
  const section = el("section", "mk-module");
  section.id = `mk-${name}`;
  const card = el("div", "mk-card");
  const body = el("div", "mk-body");
  card.append(body);
  section.append(el("h2", "mk-title", MODULES[name]), card);

  let data = null;
  let lastAttempt = 0;
  const showMessage = (text) => body.replaceChildren(el("p", "mk-muted", text));
  const update = () => {
    if (data) body.replaceChildren(...render(data));
  };
  async function refresh() {
    if (Date.now() - lastAttempt < REFRESH_MS) return;
    lastAttempt = Date.now();
    try {
      data = await load();
      update();
    } catch (error) {
      console.error(`[42monkey] ${name} :`, error);
      showMessage(`Indisponible (${error.message}). Recharge la page.`);
    }
  }

  showMessage("Chargement…");
  return { section, card, update, refresh };
}

// --- Présence ------------------------------------------------------------


function todayIn(timeZone) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function secondsBetween(days, from, to) {
  return days
    .filter((d) => d.date >= from && d.date <= to)
    .reduce((sum, d) => sum + d.total_seconds, 0);
}

function formatHours(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)}h${rest ? String(rest).padStart(2, "0") : ""}`;
}

const goalBox = el("details", "mk-goal");
const goalSummary = el("summary", "mk-muted", "⚙ Objectif");
const goalLabel = el("label", "", "France Travail");
const goalInput = el("input");
goalInput.type = "number";
goalInput.min = "0";
goalInput.max = "168";
goalInput.step = "0.5";
goalInput.placeholder = "aucun";
goalInput.value = localStorage.getItem(GOAL_KEY) ?? "";
goalLabel.append(goalInput, "h / semaine");
goalBox.append(goalSummary, goalLabel);

const presence = createModule("presence", () => fetchJson(ATTENDANCE_URL), renderAttendance);
presence.card.append(goalBox);
goalInput.addEventListener("input", () => {
  localStorage.setItem(GOAL_KEY, goalInput.value);
  presence.update();
});

// Objectif hebdomadaire ramené au mois ; aujourd'hui compte dans les jours restants.
function monthlyGoal(daysInMonth) {
  return Math.max(0, Number(goalInput.value) || 0) * 3600 * daysInMonth / 7;
}

function goalNodes(done, goal, daysLeft) {
  const toMinute = (seconds) => Math.ceil(seconds / 60) * 60;
  const remaining = toMinute(Math.max(0, goal - done));
  const bar = el("div", "mk-bar");
  const fill = el("div");
  fill.style.width = `${Math.min(100, (done / goal) * 100)}%`;
  bar.append(fill);
  const text = remaining === 0
    ? "Objectif atteint 🎉"
    : `Restant : ${formatHours(remaining)}, ${daysLeft} jour${daysLeft > 1 ? "s" : ""}, ${formatHours(toMinute(remaining / daysLeft))}/jour`;
  return [bar, el("p", "mk-muted", text)];
}

function renderAttendance({ days, timezone }) {
  const today = todayIn(timezone);
  const [year, month, day] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prefix = today.slice(0, 8);
  const seconds = secondsBetween(days, `${prefix}01`, `${prefix}${lastDay}`);
  const goal = monthlyGoal(lastDay);
  const monthName = new Intl.DateTimeFormat("fr", { month: "long", timeZone: "UTC" })
    .format(new Date(`${today}T00:00:00Z`));

  return [
    el("p", "mk-muted", `Du 1er au ${lastDay} ${monthName}`),
    el("p", "mk-total", goal ? `${formatHours(seconds)}/${formatHours(goal)}` : formatHours(seconds)),
    ...(goal ? goalNodes(seconds, goal, lastDay - day + 1) : []),
  ];
}

// --- Ratio de reviews ----------------------------------------------------

// given / received : dates de toutes les reviews terminées.
async function loadReviews() {
  const { given, received } = await fetchJson(REVIEWS_URL);
  const sinceCursus = (dates) => dates.filter((date) => Date.parse(date) >= CURSUS_START);
  return { given: sinceCursus(given), received: sinceCursus(received) };
}

function renderReviews({ given, received }) {
  const ratio = received.length
    ? (given.length / received.length).toLocaleString("fr", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "—";
  return [
    el("p", "mk-total", ratio),
    el("p", "mk-muted", `Données : ${given.length} · Reçues : ${received.length} (hors piscine)`),
  ];
}

const reviews = createModule("reviews", loadReviews, renderReviews);

// --- Réglages ------------------------------------------------------------

const settings = el("details");
settings.id = "mk-settings";
const summary = el("summary", "", "⚙");
summary.title = "42monkey : blocs affichés";
const panel = el("div", "mk-panel");
settings.append(summary, panel);

const hiddenAtStart = loadHidden();
const boxes = [];
function addToggles(group) {
  for (const [name, title] of Object.entries(group)) {
    const box = el("input");
    box.type = "checkbox";
    box.name = name;
    box.checked = !hiddenAtStart.includes(name);
    const label = el("label");
    label.append(box, title);
    panel.append(label);
    boxes.push(box);
  }
}
addToggles(BLOCKS);
panel.append(el("hr"));
addToggles(MODULES);

panel.addEventListener("change", () => {
  const hidden = boxes.filter((b) => !b.checked).map((b) => b.name);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(hidden));
  applyHidden(hidden);
});

// Ouvrir un .user.js déclenche la page d'installation de Tampermonkey.
const update = el("a", "mk-update", `Version ${VERSION}`);
update.href = SCRIPT_URL;
update.target = "_blank";
update.rel = "noopener";
panel.append(update);

async function checkUpdate() {
  update.classList.remove("mk-available");
  update.textContent = "Vérification…";
  try {
    const res = await fetch(SCRIPT_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const latest = (await res.text()).match(/^\/\/ @version\s+(\S+)/m)[1];
    const available = latest.localeCompare(VERSION, "en", { numeric: true }) > 0;
    update.classList.toggle("mk-available", available);
    update.textContent = available ? `Mettre à jour (${latest})` : `À jour (${VERSION})`;
  } catch (error) {
    console.error("[42monkey] mise à jour :", error);
    update.textContent = `Vérification impossible (${VERSION})`;
  }
}
settings.addEventListener("toggle", () => {
  if (settings.open) checkUpdate();
});

// --- Montage -------------------------------------------------------------

const style = el("style");
style.textContent = CSS_TEXT;

function refreshModules() {
  presence.refresh();
  reviews.refresh();
}

// L'intra est une SPA : les modules sont replacés à chaque retour sur l'accueil.
function mount() {
  if (!style.isConnected) (document.head ?? document.documentElement).append(style);
  if (document.body && !settings.isConnected) document.body.append(settings);
  const column = document.querySelector('[data-tour="home-todo"], [data-tour="home-wins"]')?.parentElement;
  if (!column || presence.section.parentElement === column) return;
  column.prepend(presence.section, reviews.section);
  refreshModules();
}

applyHidden(hiddenAtStart);
new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
mount();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && presence.section.isConnected) refreshModules();
});

})();
