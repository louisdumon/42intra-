// ==UserScript==
// @name         42monkey
// @namespace    42monkey
// @version      1.9.0
// @description  Masque des blocs de l'accueil de l'intra 42 et ajoute présence, ratio de reviews, tuiles et thèmes. Remplace Campus par une carte des clusters. Sur les profils : projets et examens validés, blocs masquables et redimensionnables.
// @updateURL    https://raw.githubusercontent.com/louisdumon/42intra-/main/42monkey.user.js
// @downloadURL  https://raw.githubusercontent.com/louisdumon/42intra-/main/42monkey.user.js
// @match        https://intra.42.tech/*
// @match        https://code.42.tech/en
// @match        https://code.42.tech/en?*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
"use strict";

// Page d'accueil de code.42.tech (« Fresh out of the oven ») : retour direct à l'intra.
if (location.hostname === "code.42.tech") {
  location.replace("https://intra.42.tech/student/home");
  return;
}

// Script installé en double : une seule instance s'affiche, sinon les blocs se superposent.
if (document.documentElement.hasAttribute("data-mk-running")) {
  console.warn("[42monkey] script installé en double : supprime une des copies dans Tampermonkey.");
  return;
}
document.documentElement.setAttribute("data-mk-running", "");

const STORAGE_KEY = "42monkey-hidden";
const GOAL_KEY = "42monkey-weekly-goal"; // heures par semaine, 0 = désactivé
const SCRIPT_URL = "https://raw.githubusercontent.com/louisdumon/42intra-/main/42monkey.user.js";
const VERSION = GM_info.script.version;
const LAYOUT_KEY = "42monkey-layout"; // { bloc: { x, y, w, h } }, h null = hauteur du contenu
const COLS = 12;
const ROW = 8; // px
const GAP = 24; // px
const MIN_W = 3;
const MIN_H = 10;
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

const THEME_KEY = "42monkey-theme";
// hue : teinte oklch, chroma : saturation relative à la palette d'origine.
const THEMES = {
  graphite: { title: "Graphite", hue: 260, chroma: 0.08 },
  foret: { title: "Forêt", hue: 160, chroma: 0.7 },
  prune: { title: "Prune", hue: 310, chroma: 0.9 },
  bordeaux: { title: "Bordeaux", hue: 15, chroma: 0.85 },
};
// Palette « brand » de l'intra : [clarté, chroma] de chaque nuance.
const BRAND = {
  25: [0.977, 0.011], 50: [0.961, 0.018], 100: [0.946, 0.025], 200: [0.902, 0.046],
  300: [0.847, 0.073], 400: [0.764, 0.109], 500: [0.637, 0.137], 600: [0.555, 0.134],
  700: [0.452, 0.113], 800: [0.35, 0.093], 900: [0.242, 0.07], 950: [0.161, 0.045],
};
const THEMES_CSS = Object.entries(THEMES).map(([name, { hue, chroma }]) => {
  const shades = Object.entries(BRAND).map(([shade, [l, c]]) =>
    `--color-brand-${shade}: oklch(${l} ${(c * chroma).toFixed(4)} ${hue});`);
  return `html[data-mk-theme="${name}"] { ${shades.join(" ")} }`;
}).join("\n");

const CSS_TEXT = `
${THEMES_CSS}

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
.mk-module .mk-bar > div { height: 100%; border-radius: 4px; background: var(--color-brand-500, #6388e3); }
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
.mk-module .mk-row { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.mk-module .mk-row button {
  padding: 0.25rem 0.625rem;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.75rem;
  cursor: pointer;
}
.mk-module .mk-row button[aria-expanded="true"] { background: color-mix(in srgb, currentColor 12%, transparent); }
#mk-history { max-height: 20rem; margin-top: 0.5rem; overflow: auto; }
#mk-history h3 { margin: 0.5rem 0 0.25rem; font-size: 0.75rem; font-weight: 700; }
#mk-history ul { margin: 0; padding: 0; list-style: none; }
#mk-history li { display: flex; gap: 0.5rem; padding: 0.25rem 0; font-size: 0.8125rem; }
#mk-history li > :nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#mk-history a { color: inherit; font-weight: 700; text-decoration: underline; }

#mk-settings, #mk-psettings { position: fixed; right: 16px; bottom: 16px; z-index: 50; color: #fff; font-size: 14px; }
html:not(:has([data-tour="home-wins"])) #mk-settings { display: none; }
#mk-settings summary, #mk-psettings summary {
  width: 36px;
  margin-left: auto;
  border: 1px solid #ffffff26;
  border-radius: 50%;
  background: var(--color-brand-900, #0a1e41);
  font-size: 18px;
  line-height: 34px;
  text-align: center;
  list-style: none;
  cursor: pointer;
}
#mk-settings .mk-panel, #mk-psettings .mk-panel {
  position: absolute;
  right: 0;
  bottom: 44px;
  width: max-content;
  padding: 10px 14px;
  border: 1px solid #ffffff26;
  border-radius: 8px;
  background: var(--color-brand-900, #0a1e41);
}
#mk-settings label, #mk-psettings label { display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: pointer; }
#mk-settings hr, #mk-psettings hr { margin: 8px 0; border: 0; border-top: 1px solid #ffffff40; }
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
#mk-settings .mk-available { background: var(--color-brand-500, #6388e3); font-weight: 700; }
#mk-settings input, #mk-psettings input { margin: 0; accent-color: var(--color-brand-500, #6388e3); }
#mk-settings button, #mk-editbar button, #mk-psettings button {
  padding: 6px 10px;
  border: 1px solid #ffffff26;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
#mk-settings select {
  flex: 1;
  padding: 4px 6px;
  border: 1px solid #ffffff26;
  border-radius: 4px;
  background: var(--color-brand-900, #0a1e41);
  color: inherit;
  font: inherit;
}
#mk-settings button, #mk-psettings button { width: 100%; margin-top: 8px; }
#mk-editbar {
  position: fixed;
  bottom: 16px;
  left: 50%;
  z-index: 50;
  display: none;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border: 1px solid #ffffff26;
  border-radius: 8px;
  background: var(--color-brand-900, #0a1e41);
  color: #fff;
  font-size: 14px;
  transform: translateX(-50%);
}
html[data-mk-edit] #mk-editbar { display: flex; }
#mk-editbar .mk-done { background: var(--color-brand-500, #6388e3); font-weight: 700; }

/* Tuiles : les colonnes d'origine s'effacent, chaque bloc se place dans une seule grille */
html[data-mk-tiled] [data-mk-grid][data-mk-grid][data-mk-grid] {
  display: grid !important;
  grid-template-columns: repeat(${COLS}, minmax(0, 1fr)) !important;
  grid-template-rows: none !important;
  grid-auto-rows: ${ROW}px !important;
  gap: 0 ${GAP}px !important;
}
html[data-mk-tiled] [data-mk-flat] { display: contents !important; }
html[data-mk-tiled] .mk-module .mk-card { flex: 1; }

/* Profils (data-mk-profile est posé sur <html> par mountProfile()) */
html:not([data-mk-profile]) #mk-psettings { display: none; }
#mk-psettings .mk-panel p { margin: 0 0 4px; opacity: 0.65; font-size: 12px; }
#mk-compare[hidden] { display: none !important; }
#mk-compare .mk-chips { display: flex; flex-wrap: wrap; gap: 6px; }
#mk-compare .mk-chip {
  padding: 2px 8px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 4px;
  font-size: 12px;
}
#mk-compare .mk-tl { overflow: hidden; cursor: grab; touch-action: none; user-select: none; }
#mk-compare .mk-tl.mk-grabbing { cursor: grabbing; }
#mk-compare .mk-tl svg { display: block; }
#mk-compare .mk-axis { stroke: currentColor; stroke-opacity: 0.25; }
#mk-compare .mk-now { stroke: currentColor; stroke-opacity: 0.4; stroke-dasharray: 2 3; }
#mk-compare .mk-tick { fill: currentColor; fill-opacity: 0.55; font-size: 10px; text-anchor: middle; }
#mk-compare .mk-pole { stroke: var(--color-brand-500, #6388e3); }
#mk-compare .mk-foot { fill: var(--color-brand-500, #6388e3); }
#mk-compare .mk-flag rect { fill: var(--color-brand-500, #6388e3); stroke: var(--color-brand-500, #6388e3); }
#mk-compare .mk-flag text { fill: #fff; font-size: 11px; font-weight: 600; }
#mk-compare .mk-flag.mk-exam rect { fill-opacity: 0.15; }
#mk-compare .mk-flag.mk-exam text { fill: currentColor; }
#mk-compare .mk-zoom { display: flex; gap: 4px; }
#mk-compare .mk-zoom button {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
html[data-mk-profile] [data-mk-empty] { display: none !important; }
html[data-mk-profile] [data-mk-onecol] { grid-template-columns: minmax(0, 1fr) !important; }

/* Clusters : l'entrée du menu prend la place de Campus, data-mk-clusters est posé sur <html> par mountClusters() */
li:has(+ #mk-nav-clusters) { display: none !important; }
html[data-mk-clusters] main > :not(#mk-clusters),
html[data-mk-clusters] :is(#mk-settings, #mk-psettings) { display: none !important; }
html[data-mk-clusters] aside li:not(#mk-nav-clusters) a:is([aria-current="page"], [data-status="active"]) {
  background: transparent !important;
  font-weight: 400 !important;
}
#mk-clusters {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  gap: 2rem;
  box-sizing: border-box;
  width: 100%;
  max-width: min(100%, 110rem);
  margin-inline: auto;
  padding: 0 1.5rem 2rem;
}
#mk-clusters input {
  width: 200px;
  margin-inline-start: auto;
  padding: 5px 8px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 5%, transparent);
  color: inherit;
  font: inherit;
  font-size: 13px;
}
#mk-clusters .mk-you { padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--color-green-500, #22c55e) 22%, transparent); font-weight: 600; }
#mk-clusters .mk-occupancy { flex: 0 1 160px; height: 6px; overflow: hidden; border-radius: 3px; background: color-mix(in srgb, currentColor 12%, transparent); }
#mk-clusters .mk-occupancy > i { display: block; height: 100%; background: var(--color-brand-500, #6388e3); }
#mk-clusters .mk-dot { display: inline-block; width: 8px; height: 8px; margin-right: 5px; border-radius: 2px; vertical-align: middle; }
#mk-clusters .mk-plan {
  position: relative;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, currentColor 10%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, currentColor 3%, transparent);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
#mk-clusters .mk-plan.mk-grabbing { cursor: grabbing; }
#mk-clusters .mk-plan.mk-grabbing .mk-seat { pointer-events: none; }
#mk-clusters .mk-seats { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
#mk-clusters .mk-planzoom { position: absolute; top: 8px; right: 8px; z-index: 3; display: flex; flex-direction: column; gap: 4px; }
#mk-clusters .mk-planzoom button {
  width: 30px;
  height: 30px;
  border: 1px solid #ffffff33;
  border-radius: 6px;
  background: var(--color-brand-900, #0a1e41);
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
}
#mk-clusters .mk-planzoom button:hover { border-color: var(--color-brand-500, #6388e3); }
#mk-clusters .mk-seat {
  position: absolute;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, currentColor 10%, transparent);
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 5%, transparent);
  color: inherit;
  font: 600 9px var(--font-mono, ui-monospace, monospace);
  text-decoration: none;
}
#mk-clusters .mk-seat > span { opacity: 0.35; }
#mk-clusters .mk-seat > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
#mk-clusters .mk-seat > b {
  position: absolute;
  inset: auto 0 0;
  overflow: hidden;
  background: #0000008c;
  color: #fff;
  font-size: 8px;
  text-align: center;
  white-space: nowrap;
}
#mk-clusters .mk-taken {
  border-color: color-mix(in srgb, var(--color-brand-500, #6388e3) 70%, transparent);
  background: color-mix(in srgb, var(--color-brand-500, #6388e3) 30%, transparent);
  cursor: pointer;
}
#mk-clusters .mk-taken:hover { z-index: 1; box-shadow: 0 4px 14px #00000059; transform: scale(1.15); }
#mk-clusters .mk-mine { border: 2px solid var(--color-green-500, #22c55e); }
#mk-clusters .mk-hit { z-index: 2; outline: 3px solid var(--color-amber-400, #fbbf24); outline-offset: 1px; }
`;

const ATTENDANCE_URL = "https://groxy.prod.42.tech/chronos2/learners/attendances/me";
const REVIEWS_URL = "https://groxy.prod.42.tech/adventure/student/me/reviews/done";
const SLOTS_URL = "https://groxy.prod.42.tech/almanach/student/slots";
const USERS_URL = "https://groxy.prod.42.tech/whois/v1/public/user";
const ATTEMPTS_URL = "https://groxy.prod.42.tech/adventure/student/me/attempts/projects";
const PROGRAMS_URL = "https://groxy.prod.42.tech/interchange/student/me";
const SESSIONS_URL = "https://groxy.prod.42.tech/adventure/student/me/sessions";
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
  const row = el("div", "mk-row");
  row.append(el("p", "mk-total", ratio), historyButton);
  return [
    row,
    el("p", "mk-muted", `Données : ${given.length} · Reçues : ${received.length} (hors piscine)`),
  ];
}

const reviews = createModule("reviews", loadReviews, renderReviews);

// Historique : l'API du ratio ne donne que des dates. Les reviews données viennent du calendrier,
// les reçues des tentatives de chaque projet. Chargé seulement à l'ouverture.
const historyBox = el("div");
historyBox.id = "mk-history";
historyBox.hidden = true;
const historyButton = button("Historique", toggleHistory);
historyButton.setAttribute("aria-expanded", "false");
reviews.card.append(historyBox);
let historyLoadedAt = 0;

const unique = (values) => [...new Set(values.filter(Boolean))];

// Appelle l'API par paquets pour ne pas dépasser la taille d'une adresse.
function fetchBatches(ids, size, urlOf) {
  const batches = [];
  for (let i = 0; i < ids.length; i += size) batches.push(ids.slice(i, i + size));
  return Promise.all(batches.map((batch) => fetchJson(urlOf(batch))));
}

// Le calendrier de l'intra ne remonte pas avant le 7 décembre 2026.
async function loadGiven() {
  const step = 90 * 24 * 3600 * 1000; // fenêtre utilisée par l'intra
  const now = Date.now();
  const windows = [];
  for (let from = CURSUS_START; from < now; from += step) {
    const query = new URLSearchParams({
      from: new Date(from).toISOString(),
      to: new Date(Math.min(from + step, now)).toISOString(),
    });
    windows.push(fetchJson(`${SLOTS_URL}?${query}`));
  }
  // Un créneau à cheval sur deux fenêtres est renvoyé deux fois.
  const slots = new Map();
  for (const { slots: found } of await Promise.all(windows)) {
    for (const slot of found) slots.set(slot["slot-id"], slot);
  }
  return [...slots.values()]
    .filter((slot) => slot.type === "review" && slot.finished && slot["my-role"] === "owner")
    .map((slot) => {
      const participants = slot.participants ?? [];
      return {
        date: new Date(slot["start-at"]),
        attempt: participants.map((p) => p.metadata?.["attempt-id"]).find(Boolean),
        people: unique(participants.map((p) => p["user-id"])),
      };
    });
}

async function loadReceived() {
  const programs = (await fetchJson(`${PROGRAMS_URL}/programs`))
    .filter((p) => !p.end_at || Date.parse(p.end_at) >= CURSUS_START);
  const perProgram = await Promise.all(programs.map(async ({ session_id: session }) => {
    const { program } = await fetchJson(`${PROGRAMS_URL}/program/${session}`);
    const projects = unique([
      ...(program.user_modules ?? []).flatMap((m) => m.projects ?? []),
      ...(program.other_activities ?? []),
      ...(program.outside_projects ?? []),
    ].filter((p) => p.status !== "LOCKED").map((p) => p.project_id));
    return Promise.all(projects.map((id) => optional(fetchJson(`${SESSIONS_URL}/${session}/projects/${id}`))));
  }));
  return perProgram.flat().flatMap(({ project, attempts }) => (attempts ?? [])
    .flatMap((attempt) => attempt.review_steps ?? [])
    .filter((step) => step.method_type === "review" && step.reviewer_id && ["VALIDATED", "FAILED"].includes(step.action))
    .map((step) => ({ date: new Date(step.created_at), people: [step.reviewer_id], project: project?.name })));
}

// Une donnée secondaire absente n'empêche pas d'afficher le reste.
const optional = (promise) => promise.catch((error) => {
  console.error("[42monkey] historique :", error);
  return {};
});

async function loadHistory() {
  const [given, received, done] = await Promise.all([loadGiven(), loadReceived(), loadReviews()]);
  const entries = [...given, ...received];
  const [users, projects] = await Promise.all([
    optional(fetchBatches(unique(entries.flatMap((e) => e.people)), 100,
      (ids) => `${USERS_URL}?ids=${ids.map(encodeURIComponent).join(",")}`).then((found) => Object.assign({}, ...found))),
    optional(fetchBatches(unique(given.map((e) => e.attempt)), 50,
      (ids) => `${ATTEMPTS_URL}?${ids.map((id) => `attempt-id=${encodeURIComponent(id)}`).join("&")}`)
      .then((found) => Object.fromEntries(found.flatMap((p) => p.attempts ?? []).map((a) => [a["attempt-id"], a["project-name"]])))),
  ]);
  const finish = (list) => list
    .filter((entry) => entry.date >= CURSUS_START)
    .sort((a, b) => b.date - a.date)
    .map((entry) => ({
      ...entry,
      people: entry.people.map((id) => users[id]?.username),
      project: entry.project ?? projects[entry.attempt] ?? "",
    }));
  return { given: finish(given), received: finish(received), done };
}

// total : nombre compté par le ratio, pour signaler les reviews que l'intra ne détaille plus.
function historyList(title, entries, total) {
  const list = el("ul");
  for (const { date, people, project } of entries) {
    const names = el("span");
    (people.length ? people : [null]).forEach((login, i) => {
      if (i) names.append(", ");
      if (!login) return names.append("Inconnu");
      const link = el("a", "", login);
      link.href = `/student/users/${encodeURIComponent(login)}`;
      names.append(link);
    });
    const projectNode = el("span", "mk-muted", project);
    projectNode.title = project;
    const when = el("time", "mk-muted", date.toLocaleDateString("fr", { day: "numeric", month: "short" }));
    when.dateTime = date.toISOString();
    when.title = date.toLocaleString("fr", { dateStyle: "full", timeStyle: "short" });
    const item = el("li");
    item.append(names, projectNode, when);
    list.append(item);
  }
  const missing = total - entries.length;
  return [
    el("h3", "", `${title} (${Math.max(total, entries.length)})`),
    list,
    ...(missing > 0 ? [el("p", "mk-muted", `${missing} sans détail : l'intra ne donne plus le nom.`)] : []),
    ...(total || entries.length ? [] : [el("p", "mk-muted", "Aucune")]),
  ];
}

async function toggleHistory() {
  historyBox.hidden = !historyBox.hidden;
  historyButton.setAttribute("aria-expanded", String(!historyBox.hidden));
  if (historyBox.hidden || Date.now() - historyLoadedAt < REFRESH_MS) return;
  historyLoadedAt = Date.now();
  if (!historyBox.querySelector("h3")) historyBox.replaceChildren(el("p", "mk-muted", "Chargement…"));
  try {
    const { given, received, done } = await loadHistory();
    historyBox.replaceChildren(
      ...historyList("J'ai review", given, done.given.length),
      ...historyList("M'ont review", received, done.received.length),
    );
  } catch (error) {
    historyLoadedAt = 0; // rouvrir relance le chargement
    console.error("[42monkey] historique :", error);
    historyBox.replaceChildren(el("p", "mk-muted", `Historique indisponible (${error.message}).`));
  }
}

// --- Tuiles --------------------------------------------------------------

// Les blocs appartiennent à React : on ne les déplace jamais dans le DOM, tout passe par le CSS.
// Pages à tuiles : l'accueil, ton profil et celui des autres, chacune avec sa disposition.
const profileTiles = (key) => ({
  key,
  anchor: "main [data-arrange-block]",
  gridOf: (block) => block.closest("section")?.parentElement,
  names: () => ["compare", ...[...document.querySelectorAll("main [data-arrange-block]")]
    .map((node) => node.getAttribute("data-arrange-block"))],
  selector: (name) => name === "compare" ? "#mk-compare" : `[data-arrange-block="${CSS.escape(name)}"]`,
  isLeft: (name, node) => Boolean(grid?.firstElementChild?.contains(node)),
});
const TILE_PAGES = {
  home: {
    key: LAYOUT_KEY,
    anchor: '[data-tour="home-todo"], [data-tour="home-wins"]',
    gridOf: (block) => block.parentElement?.parentElement,
    names: () => [...LEFT, ...RIGHT],
    selector: (name) => name in MODULES ? `#mk-${name}` : `[data-tour="home-${name}"]`,
    isLeft: (name) => LEFT.includes(name),
  },
  me: profileTiles("42monkey-layout-me"),
  profile: profileTiles("42monkey-layout-profile"),
};
let page = null; // page à tuiles affichée
let SELECTORS = {};
const root = document.documentElement;
const wide = matchMedia("(min-width: 1024px)");
const tileStyle = el("style");
const observed = new Map();
const animations = new Map();
let layout = null; // null = disposition d'origine
let grid = null;
let drag = null;
let frame = 0;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toRows = (height) => Math.ceil((height + GAP) / ROW);
const isEditing = () => root.hasAttribute("data-mk-edit");

function loadLayout(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    const valid = saved && Object.values(saved).every((t) =>
      [t.x, t.y, t.w].every(Number.isFinite) && (t.h === null || Number.isFinite(t.h)));
    return valid ? saved : null;
  } catch {
    return null;
  }
}

function visibleTiles() {
  const tiles = new Map();
  for (const [name, selector] of Object.entries(SELECTORS)) {
    const node = grid?.querySelector(selector);
    if (node?.getClientRects().length) tiles.set(name, node);
  }
  return tiles;
}

// Point de départ de l'édition : la disposition affichée, arrondie à la grille.
function snapshot() {
  const origin = grid.getBoundingClientRect();
  const cell = (origin.width + GAP) / COLS;
  const result = {};
  for (const [name, node] of visibleTiles()) {
    const rect = node.getBoundingClientRect();
    const w = clamp(Math.round((rect.width + GAP) / cell), MIN_W, COLS);
    const x = clamp(Math.round((rect.left - origin.left) / cell), 0, COLS - w);
    result[name] = { x, y: Math.round((rect.top - origin.top) / ROW), w, h: null };
  }
  return result;
}

// Chaque tuile remonte jusqu'à toucher celles placées avant elle.
function place(tiles, source, active) {
  const items = [...tiles].map(([name, node]) => {
    const tile = source[name] ?? (TILE_PAGES[page].isLeft(name, node)
      ? { x: 0, y: 1e6, w: 8, h: null }
      : { x: 8, y: 1e6, w: 4, h: null });
    return { ...tile, name, rows: tile.h ?? toRows(node.offsetHeight) };
  });
  items.sort((a, b) => a.y - b.y || (b.name === active) - (a.name === active) || a.x - b.x);
  const bottoms = Array(COLS).fill(0);
  for (const item of items) {
    item.y = Math.max(...bottoms.slice(item.x, item.x + item.w));
    bottoms.fill(item.y + item.rows, item.x, item.x + item.w);
  }
  return Object.fromEntries(items.map((item) => [item.name, item]));
}

const areaCss = ({ x, y, w, rows }) =>
  `grid-column: ${x + 1} / span ${w} !important; grid-row: ${y + 1} / span ${rows} !important;`;

function tilesCss(placed) {
  const editing = isEditing();
  let css = "";
  for (const [name, item] of Object.entries(placed)) {
    const moving = drag?.mode === "move" && drag.name === name;
    const selector = `html[data-mk-tiled] ${SELECTORS[name]}`;
    css += `${selector} {
      ${areaCss(moving ? drag.start : item)}
      position: relative !important; align-self: start !important; justify-self: stretch !important;
      box-sizing: border-box !important; width: auto !important; min-width: 0 !important;
      max-width: none !important; min-height: 0 !important; max-height: none !important; margin: 0 !important;
      height: ${item.h === null ? "auto" : `${item.h * ROW - GAP}px`} !important;
      ${item.h === null ? "" : "overflow: auto !important;"}
      ${editing ? `overflow: hidden !important; outline: 2px dashed var(--color-brand-500, #6388e3); outline-offset: 4px;
        cursor: grab; user-select: none; touch-action: none;` : ""}
      ${moving ? "z-index: 40; opacity: 0.85; cursor: grabbing;" : ""}
    }\n`;
    if (!editing) continue;
    css += `${selector} * { pointer-events: none !important; }
    ${selector}::after {
      content: ""; position: absolute; right: 0; bottom: 0; z-index: 10; width: 24px; height: 24px;
      background: linear-gradient(135deg, transparent 50%, var(--color-brand-500, #6388e3) 50%); cursor: nwse-resize;
    }\n`;
    if (moving) {
      css += `html[data-mk-tiled] [data-mk-grid]::before {
        content: ""; ${areaCss(item)} margin-bottom: ${GAP}px;
        border-radius: 8px; background: color-mix(in srgb, var(--color-brand-500, #6388e3) 25%, transparent);
      }\n`;
    }
  }
  return css;
}

// Les tuiles poussées glissent vers leur nouvelle place.
function writeCss(css, tiles) {
  if (tileStyle.textContent === css) return;
  const animated = drag ? [...tiles].filter(([name]) => name !== drag.name) : [];
  const before = animated.map(([, node]) => node.getBoundingClientRect());
  for (const [name] of animated) animations.get(name)?.cancel();
  tileStyle.textContent = css;
  const after = animated.map(([, node]) => node.getBoundingClientRect());
  animated.forEach(([name, node], i) => {
    const dx = before[i].left - after[i].left;
    const dy = before[i].top - after[i].top;
    if (!dx && !dy) return;
    animations.set(name, node.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
      { duration: 160, easing: "ease-out" },
    ));
  });
}

function currentPage() {
  if (document.querySelector(TILE_PAGES.home.anchor)) return "home";
  const kind = profileKind();
  return kind && document.querySelector(TILE_PAGES[kind].anchor) ? kind : null;
}

function findGrid() {
  const name = currentPage();
  if (name !== page) {
    page = name;
    layout = name ? loadLayout(TILE_PAGES[name].key) : null;
    drag = null;
    root.removeAttribute("data-mk-edit");
  }
  const config = TILE_PAGES[page];
  const block = config && document.querySelector(config.anchor);
  grid = (block && config.gridOf(block)) ?? null;
  SELECTORS = config ? Object.fromEntries(config.names().map((n) => [n, config.selector(n)])) : {};
  if (!grid) return;
  grid.setAttribute("data-mk-grid", "");
  for (const selector of Object.values(SELECTORS)) {
    let wrapper = grid.querySelector(selector)?.parentElement;
    for (; wrapper && wrapper !== grid; wrapper = wrapper.parentElement) wrapper.setAttribute("data-mk-flat", "");
  }
}

function renderTiles() {
  findGrid();
  const tiled = Boolean(grid && layout && wide.matches);
  root.toggleAttribute("data-mk-tiled", tiled);
  if (!tiled) return null;
  const tiles = visibleTiles();
  for (const name of Object.keys(SELECTORS)) {
    const node = grid.querySelector(SELECTORS[name]);
    if (observed.get(name) === node) continue;
    if (observed.get(name)) resizes.unobserve(observed.get(name));
    if (node) resizes.observe(node);
    observed.set(name, node);
  }
  const source = drag ? { ...layout, [drag.name]: drag.tile } : layout;
  const placed = place(tiles, source, drag?.name);
  writeCss(tilesCss(placed), tiles);
  return placed;
}

function scheduleTiles() {
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    renderTiles();
  });
}
const resizes = new ResizeObserver(scheduleTiles);
wide.addEventListener("change", () => {
  if (!wide.matches) setEditing(false);
  scheduleTiles();
});

function saveLayout(placed) {
  for (const [name, { x, y, w, h }] of Object.entries(placed)) layout[name] = { x, y, w, h };
  localStorage.setItem(TILE_PAGES[page].key, JSON.stringify(layout));
}

function setEditing(editing) {
  if (editing) {
    findGrid();
    if (!grid || !wide.matches) return;
    layout ??= snapshot();
    for (const node of visibleTiles().values()) node.scrollTop = 0;
  } else if (drag) {
    endDrag(false);
  }
  root.toggleAttribute("data-mk-edit", editing);
  renderTiles();
}

function resetLayout() {
  layout = null;
  if (page) localStorage.removeItem(TILE_PAGES[page].key);
  setEditing(false);
}

function tileAt(event) {
  if (!isEditing() || !root.hasAttribute("data-mk-tiled")) return null;
  for (const [name, node] of visibleTiles()) {
    if (!node.contains(event.target)) continue;
    const rect = node.getBoundingClientRect();
    const corner = rect.right - event.clientX < 28 && rect.bottom - event.clientY < 28;
    return { name, node, rect, corner };
  }
  return null;
}

// Position du pointeur dans la grille, insensible au défilement.
function pointerIn(event) {
  const origin = grid.getBoundingClientRect();
  return { x: event.clientX - origin.left, y: event.clientY - origin.top };
}

function endDrag(save) {
  const { node, pointerId } = drag;
  const placed = save ? renderTiles() : null;
  drag = null;
  node.style.removeProperty("transform");
  if (node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
  if (placed) saveLayout(placed);
  renderTiles();
}

document.addEventListener("pointerdown", (event) => {
  const hit = event.button === 0 && !drag && tileAt(event);
  if (!hit) return;
  event.preventDefault();
  const start = renderTiles()[hit.name];
  const { x, y, w, h } = start;
  drag = {
    ...hit, start, tile: { x, y, w, h }, mode: hit.corner ? "resize" : "move",
    from: pointerIn(event), pointerId: event.pointerId,
  };
  hit.node.setPointerCapture(event.pointerId);
  renderTiles();
}, true);

document.addEventListener("pointermove", (event) => {
  if (event.pointerId !== drag?.pointerId) return;
  const { start, from, rect, node } = drag;
  const pointer = pointerIn(event);
  const dx = pointer.x - from.x;
  const dy = pointer.y - from.y;
  const cell = (grid.clientWidth + GAP) / COLS;
  if (drag.mode === "move") {
    node.style.setProperty("transform", `translate(${dx}px, ${dy}px)`);
    drag.tile = {
      ...drag.tile,
      x: clamp(start.x + Math.round(dx / cell), 0, COLS - start.w),
      y: Math.max(0, start.y + Math.round(dy / ROW)),
    };
  } else {
    const h = Math.max(MIN_H, Math.round((rect.height + dy + GAP) / ROW));
    drag.tile = {
      ...drag.tile,
      w: clamp(Math.round((rect.width + dx + GAP) / cell), MIN_W, COLS - start.x),
      h: Math.abs(dy) < 2 * ROW ? start.h : h,
    };
  }
  scheduleTiles();
}, true);

for (const type of ["pointerup", "pointercancel"]) {
  document.addEventListener(type, (event) => {
    if (event.pointerId === drag?.pointerId) endDrag(type === "pointerup");
  }, true);
}

// Double-clic sur le coin : la hauteur suit de nouveau le contenu.
document.addEventListener("dblclick", (event) => {
  const hit = tileAt(event);
  if (!hit?.corner || !layout[hit.name]) return;
  layout[hit.name].h = null;
  renderTiles();
  saveLayout(renderTiles());
}, true);

document.addEventListener("click", (event) => {
  if (!tileAt(event)) return;
  event.preventDefault();
  event.stopPropagation();
}, true);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isEditing()) setEditing(false);
});

function button(text, onClick, className) {
  const node = el("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

const editBar = el("div");
editBar.id = "mk-editbar";
editBar.append(
  "Glisse pour déplacer, tire le coin pour redimensionner",
  button("Réinitialiser", resetLayout),
  button("Terminé", () => setEditing(false), "mk-done"),
);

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
panel.append(el("hr"));

function applyTheme(theme) {
  if (theme in THEMES) root.setAttribute("data-mk-theme", theme);
  else root.removeAttribute("data-mk-theme");
}
const themeSelect = el("select");
themeSelect.append(new Option("Original", ""));
for (const [name, { title }] of Object.entries(THEMES)) themeSelect.append(new Option(title, name));
const savedTheme = localStorage.getItem(THEME_KEY);
themeSelect.value = savedTheme in THEMES ? savedTheme : "";
applyTheme(themeSelect.value);
themeSelect.addEventListener("change", () => {
  localStorage.setItem(THEME_KEY, themeSelect.value);
  applyTheme(themeSelect.value);
});
const themeLabel = el("label", "", "Thème");
themeLabel.append(themeSelect);
panel.append(themeLabel);

panel.append(button("Réorganiser", () => {
  settings.open = false;
  setEditing(true);
}));

panel.addEventListener("change", () => {
  const hidden = boxes.filter((b) => !b.checked).map((b) => b.name);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(hidden));
  applyHidden(hidden);
  scheduleTiles();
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

// --- Profils -------------------------------------------------------------

// Projets et examens validés : lus sur la page Skills (la tienne sur /me), comme l'intra l'affiche.
// Aucune requête sur l'autre étudiant, et rien de lui n'est gardé après la page.
const PROFILE_HIDDEN_KEYS = { me: "42monkey-me-hidden", profile: "42monkey-profile-hidden" };
const ME_URL = "https://groxy.prod.42.tech/groxy/me";
const SKILL_DATE = /^\d{1,2}\s+\S+\s+\d{4}$/; // « 7 Dec 2026 » : sans date, la compétence n'est pas acquise
const POOL_NAME = /piscine|^(c|shell)\s?\d{2}\b|^rush\s?\d{2}|^bsq$|^exam\s?0\d|final exam/i;
const SMALL_WORD = /^(a|an|the|and|or|of|in|on|to|for|with|by|at|as|from|into|via|vs|&|-|—|et|de|du|des|la|le|les|en|à)$/i;

// Les compétences de la piscine sont des phrases (« Use the write system call »),
// celles du tronc commun des titres (« Linked Lists »).
function sentenceLike(skill) {
  const words = skill.replace(/['"‘’“”().,:;!?]/g, " ").split(/\s+/).filter(Boolean);
  return words.length >= 3 && words.slice(1).some((w) => !SMALL_WORD.test(w) && /^[a-zà-ÿ]/.test(w));
}
const isPool = (name, skills) => POOL_NAME.test(name) || skills.filter(sentenceLike).length * 2 > skills.length;

function readSkillsPage(doc) {
  const page = doc.querySelector("main [data-skills-page]");
  const list = page?.querySelector('section[aria-label="Skills"], section[aria-label="Compétences"]') ?? page?.querySelector("section");
  if (!list || list.querySelector('input[type="search"]')?.value) return null;
  const acts = new Map();
  let rows = 0;
  for (const b of list.querySelectorAll("button")) {
    const spans = [...(b.parentElement?.parentElement?.children ?? [])]
      .filter((e) => e.tagName === "SPAN").map((e) => e.textContent.trim());
    const using = spans.find((t) => /^(With|Avec)\s/.test(t));
    const date = spans.find((t) => SKILL_DATE.test(t));
    if (!using || !date) continue;
    rows++;
    const name = using.replace(/^(With|Avec)\s+/, "");
    if (!acts.has(name)) acts.set(name, { name, at: Infinity, skills: [] });
    const act = acts.get(name);
    act.skills.push(b.textContent.trim());
    act.at = Math.min(act.at, Date.parse(date) || Infinity);
  }
  const crumb = [...page.querySelectorAll('nav[aria-label="Breadcrumb"] a')].pop()?.getAttribute("href") ?? "";
  const want = page.querySelector("#page-top")?.textContent.match(/(\d+)\s+(acquired|earned|acquises?)/i);
  return {
    crumb: decodeURIComponent(crumb).toLowerCase(),
    rows,
    want: want ? Number(want[1]) : null,
    acts: [...acts.values()].filter((a) => !isPool(a.name, a.skills))
      .map(({ name, at }) => ({ name, at: Number.isFinite(at) ? at : 0, exam: /\bexam/i.test(name) })),
  };
}

// La page Skills est chargée dans un cadre caché (le script ne s'y lance pas : @noframes).
function loadSkills(href, crumb) {
  return new Promise((resolve, reject) => {
    const frame = el("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1200px;height:900px;visibility:hidden;border:0";
    frame.src = href;
    const start = Date.now();
    let last = -1;
    let still = 0;
    const finish = (fn, value) => {
      clearInterval(timer);
      frame.remove();
      fn(value);
    };
    const timer = setInterval(() => {
      let read = null;
      try {
        read = frame.contentDocument && readSkillsPage(frame.contentDocument);
      } catch {
        return finish(reject, new Error("cadre refusé"));
      }
      if (Date.now() - start > 20000) return finish(reject, new Error("délai dépassé"));
      if (!read || read.crumb !== crumb.toLowerCase()) return;
      still = read.rows === last ? still + 1 : 0;
      last = read.rows;
      if ((read.want !== null && read.rows >= read.want) || (read.rows > 0 && still >= 4) || (read.want === 0 && still >= 2)) {
        finish(resolve, read.acts);
      }
    }, 300);
    document.body.append(frame);
  });
}

let mePromise = null;
const fetchMe = () => (mePromise ??= fetchJson(ME_URL).catch((error) => {
  mePromise = null;
  throw error;
}));
const myLogin = () => fetchMe().then((me) => String(me.username ?? "").toLowerCase());

let mine = null;
const myActivities = () => (mine ??= loadSkills("/student/me/skills", "/student/me").catch((error) => {
  mine = null;
  throw error;
}));

const peers = new Map(); // login -> promesse, le temps de la page
function peerActivities(login) {
  const key = login.toLowerCase();
  if (!peers.has(key)) {
    const promise = loadSkills(`/student/users/${encodeURIComponent(login)}/skills`, `/student/users/${login}`);
    promise.catch(() => peers.delete(key));
    peers.set(key, promise);
  }
  return peers.get(key);
}

// Bloc « Projets », avec la structure et les classes des blocs de l'intra.
const LABEL = "text-xs text-brand-900/70 dark:text-white/80 font-semibold uppercase tracking-wide";
const MUTED = "text-sm text-black/60 dark:text-white/60";
const compare = el("section", "relative flex flex-col");
compare.id = "mk-compare";
const compareHead = el("div", "flex min-h-8 items-center gap-2 pb-3");
compareHead.innerHTML = `<span class="flex text-(--color-text-secondary)"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="size-4 shrink-0" aria-hidden="true"><path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/></svg></span>`;
compareHead.append(el("h2", "tracking-tight text-trim text-lg text-brand-950 dark:text-white min-w-0 flex-1 break-words font-sans font-semibold", "Projets & examens"));
const compareCard = el("div", "border bg-white/4 text-brand-950 border-brand-900/20 dark:text-white dark:border-white/8 p-4 flex flex-col gap-3 rounded-xs");
compare.append(compareHead, compareCard);
let compareFor = null;

// Du plus récent au plus ancien ; la date est au survol.
function chips(title, acts) {
  const box = el("div", "flex flex-col gap-2");
  const list = el("div", "mk-chips");
  for (const { name, at } of [...acts].sort((a, b) => b.at - a.at || a.name.localeCompare(b.name))) {
    const chip = el("span", "mk-chip", name);
    if (at) chip.title = new Date(at).toLocaleDateString("fr");
    list.append(chip);
  }
  box.append(el("p", LABEL, `${title} · ${acts.length}`), list);
  return box;
}

// Frise : un drapeau par validation (plein : projet, contour : examen), date au survol.
// Zoom : molette ou boutons ; glisser de gauche à droite pour se déplacer.
const SVG_NS = "http://www.w3.org/2000/svg";
const DAY = 86400000;
function svg(tag, attrs, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

const measure = document.createElement("canvas").getContext("2d");
function labelWidth(text, font) {
  measure.font = font;
  return Math.ceil(measure.measureText(text).width) + 12;
}

// Graduations adaptées au zoom : mois, semaines (lundis) ou jours.
function ticks(from, to) {
  const days = (to - from) / DAY;
  const out = [];
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  if (days > 120) {
    d.setDate(1);
    for (; d <= to; d.setMonth(d.getMonth() + 1)) {
      out.push([d.getTime(), d.toLocaleDateString("fr", d.getMonth() ? { month: "short" } : { month: "short", year: "numeric" })]);
    }
  } else {
    const step = days > 21 ? 7 : Math.max(1, Math.ceil(days / 12));
    if (step === 7) d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    for (; d <= to; d.setDate(d.getDate() + step)) out.push([d.getTime(), d.toLocaleDateString("fr", { day: "numeric", month: "short" })]);
  }
  return out.filter(([t]) => t >= from);
}

function timeline(acts) {
  const dated = acts.filter((a) => a.at).sort((a, b) => a.at - b.at);
  if (!dated.length) return null;
  const first = dated[0].at;
  const last = dated[dated.length - 1].at;
  const full = [first - 7 * DAY, Math.max(Date.now(), last) + 7 * DAY];
  let range = [...full];

  const view = el("div", "mk-tl");
  view.title = "Molette pour zoomer, glisser pour se déplacer";
  const zoomButton = (text, title, onClick) => {
    const b = button(text, onClick);
    b.title = title;
    return b;
  };
  const ago = Math.floor((Date.now() - last) / DAY);
  const weeks = Math.max(1, Math.round((last - first) / (7 * DAY)));
  const head = el("div", "flex items-center gap-2");
  const zoom = el("div", "mk-zoom");
  zoom.append(
    zoomButton("−", "Dézoomer", () => zoomAt(1.6, 0.5)),
    zoomButton("+", "Zoomer", () => zoomAt(1 / 1.6, 0.5)),
    zoomButton("⟲", "Tout voir", () => { range = [...full]; draw(); }),
  );
  head.append(el("p", `${LABEL} flex-1`, `Rythme · ${dated.length} en ${weeks} sem. · dernier ${ago < 1 ? "aujourd'hui" : `il y a ${ago} j`}`), zoom);

  function zoomAt(factor, ratio) {
    const span = range[1] - range[0];
    const next = clamp(span * factor, 3 * DAY, (full[1] - full[0]) * 1.5);
    const anchor = range[0] + ratio * span;
    range = [anchor - ratio * next, anchor + (1 - ratio) * next];
    draw();
  }

  function draw() {
    const W = view.clientWidth;
    if (!W) return;
    const style = getComputedStyle(view);
    const font = `600 11px ${style.fontFamily}`;
    const x = (t) => ((t - range[0]) / (range[1] - range[0])) * W;
    const LANE = 20;
    const MAX_LANES = 6;
    // Chaque étiquette prend la première rangée libre ; près du bord droit, elle part vers la gauche.
    const ends = [];
    const flags = dated.map((act) => {
      const cx = x(act.at);
      const w = labelWidth(act.name, font);
      const left = cx + w > W ? cx - w : cx;
      let lane = ends.findIndex((end) => end < left - 4);
      if (lane === -1) lane = ends.length < MAX_LANES ? ends.length : ends.indexOf(Math.min(...ends));
      ends[lane] = left + w;
      return { act, cx, w, left, lane };
    });
    const lanes = Math.max(1, ends.length);
    const AXIS = lanes * LANE + 8;
    const H = AXIS + 20;
    const chart = svg("svg", { width: W, height: H, role: "img" });
    chart.append(svg("line", { x1: 0, x2: W, y1: AXIS, y2: AXIS, class: "mk-axis" }));
    for (const [t, text] of ticks(range[0], range[1])) {
      const at = x(t);
      chart.append(svg("line", { x1: at, x2: at, y1: AXIS, y2: AXIS + 4, class: "mk-axis" }),
        svg("text", { x: at, y: H - 3, class: "mk-tick" }, text));
    }
    const now = x(Date.now());
    chart.append(svg("line", { x1: now, x2: now, y1: 0, y2: AXIS, class: "mk-now" }));
    for (const { act, cx, w, left, lane } of flags) {
      const top = AXIS - (lane + 1) * LANE;
      const flag = svg("g", { class: act.exam ? "mk-flag mk-exam" : "mk-flag" });
      flag.append(
        svg("title", {}, `${act.name} · ${new Date(act.at).toLocaleDateString("fr")}`),
        svg("line", { x1: cx, x2: cx, y1: top, y2: AXIS, class: "mk-pole" }),
        svg("rect", { x: left, y: top, width: w, height: 16, rx: 3 }),
        svg("text", { x: left + 6, y: top + 11.5 }, act.name),
        svg("circle", { cx, cy: AXIS, r: 2.5, class: "mk-foot" }),
      );
      chart.append(flag);
    }
    view.replaceChildren(chart);
  }

  view.addEventListener("wheel", (event) => {
    const ratio = (event.clientX - view.getBoundingClientRect().left) / view.clientWidth;
    event.preventDefault();
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      const shift = (event.deltaX / view.clientWidth) * (range[1] - range[0]);
      range = [range[0] + shift, range[1] + shift];
      draw();
    } else {
      zoomAt(Math.exp(clamp(event.deltaY, -100, 100) * 0.004), ratio);
    }
  }, { passive: false });

  let pan = null;
  view.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    pan = { x: event.clientX, range: [...range], id: event.pointerId };
    view.setPointerCapture(event.pointerId);
    view.classList.add("mk-grabbing");
  });
  view.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pan?.id) return;
    const shift = ((pan.x - event.clientX) / view.clientWidth) * (pan.range[1] - pan.range[0]);
    range = [pan.range[0] + shift, pan.range[1] + shift];
    draw();
  });
  for (const type of ["pointerup", "pointercancel"]) {
    view.addEventListener(type, () => {
      pan = null;
      view.classList.remove("mk-grabbing");
    });
  }
  view.addEventListener("dblclick", () => {
    range = [...full];
    draw();
  });
  new ResizeObserver(draw).observe(view);

  const box = el("div", "flex flex-col gap-2");
  box.append(head, view);
  return box;
}

function renderActivities(acts) {
  const projects = acts.filter((a) => !a.exam);
  const exams = acts.filter((a) => a.exam);
  const nodes = [];
  if (projects.length) nodes.push(chips("Projets", projects));
  if (exams.length) nodes.push(chips("Examens", exams));
  if (!nodes.length) nodes.push(el("p", MUTED, "Rien de validé hors piscine."));
  const frise = timeline(acts);
  if (frise) nodes.push(frise);
  return nodes;
}

// login null : ton propre profil (/student/me).
async function runCompare(login) {
  const target = login ?? "/me";
  compare.hidden = false;
  compareCard.replaceChildren(el("p", MUTED, "Chargement…"));
  try {
    if (login && await myLogin().catch(() => "") === login.toLowerCase()) {
      compare.hidden = true;
      return;
    }
    const acts = await (login ? peerActivities(login) : myActivities());
    if (compareFor !== target) return;
    compareCard.replaceChildren(...renderActivities(acts));
  } catch (error) {
    console.error("[42monkey] projets :", error);
    if (compareFor === target) compareCard.replaceChildren(el("p", MUTED, `Indisponible (${error.message}). Recharge la page.`));
  }
  scheduleProfile();
  scheduleTiles();
}

// Blocs masqués : tout passe par le CSS, les blocs de React ne sont jamais déplacés.
const loadJson = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
let pKind = null; // "me", "profile" ou null
let pHidden = new Set();
const pStyle = el("style");

const blockSelector = (name) => name === "hero" ? "main .animate-enter"
  : name === "compare" ? "#mk-compare"
  : `main [data-arrange-block="${CSS.escape(name)}"]`;
const blockName = (node) => node === compare ? "compare" : node.getAttribute("data-arrange-block");
const profileGrid = () => document.querySelector("main [data-arrange-block]")?.closest("section")?.parentElement ?? null;

function profileLogin() {
  const match = location.pathname.match(/^\/student\/users\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function profileKind() {
  if (/^\/student\/me\/?$/.test(location.pathname)) return "me";
  return profileLogin() ? "profile" : null;
}

function applyProfile() {
  let css = "";
  for (const name of pHidden) css += `html[data-mk-profile] ${blockSelector(name)} { display: none !important; }\n`;
  pStyle.textContent = css;
  scheduleProfile();
  scheduleTiles();
}

function saveProfile() {
  if (pKind) localStorage.setItem(PROFILE_HIDDEN_KEYS[pKind], JSON.stringify([...pHidden]));
}

// Une colonne dont tous les blocs sont masqués laisse toute la largeur à l'autre.
function layoutProfile() {
  const grid = profileGrid();
  if (!grid) return;
  const shown = (node) => {
    const name = blockName(node);
    if (!name) return node.offsetHeight > 0;
    return !pHidden.has(name) && !(node === compare && compare.hidden);
  };
  const sections = [...grid.children].filter((node) => node.tagName === "SECTION");
  for (const section of sections) section.toggleAttribute("data-mk-empty", ![...section.children].some(shown));
  grid.toggleAttribute("data-mk-onecol", sections.some((s) => s.hasAttribute("data-mk-empty")));
}

let profileFrame = 0;
function scheduleProfile() {
  profileFrame ||= requestAnimationFrame(() => {
    profileFrame = 0;
    mountProfile();
  });
}

function mountProfile() {
  const kind = profileKind();
  root.toggleAttribute("data-mk-profile", Boolean(kind));
  if (kind !== pKind) {
    pKind = kind;
    pHidden = new Set(kind ? loadJson(PROFILE_HIDDEN_KEYS[kind], []) : []);
    applyProfile();
  }
  if (!kind) {
    compare.remove();
    compareFor = null;
    return;
  }
  if (!pStyle.isConnected) style.after(pStyle);
  if (document.body && !psettings.isConnected) document.body.append(psettings);
  const login = profileLogin();
  const left = profileGrid()?.firstElementChild;
  if (left && compare.parentElement !== left) left.prepend(compare);
  if (left && compareFor !== (login ?? "/me")) {
    compareFor = login ?? "/me";
    runCompare(login);
  }
  layoutProfile();
}

// ⚙ des profils : la liste suit les blocs de la page affichée.
const psettings = el("details");
psettings.id = "mk-psettings";
const psummary = el("summary", "", "⚙");
psummary.title = "42monkey : blocs du profil";
const ppanel = el("div", "mk-panel");
psettings.append(psummary, ppanel);

function profileToggles() {
  const blocks = [["hero", "Bannière"]];
  if (!compare.hidden) blocks.push(["compare", "Projets & examens"]);
  for (const node of document.querySelectorAll("main [data-arrange-block]")) {
    const name = node.getAttribute("data-arrange-block");
    blocks.push([name, node.querySelector("h2")?.textContent.trim() || name]);
  }
  return blocks.map(([name, title]) => {
    const box = el("input");
    box.type = "checkbox";
    box.checked = !pHidden.has(name);
    box.addEventListener("change", () => {
      if (box.checked) pHidden.delete(name);
      else pHidden.add(name);
      saveProfile();
      applyProfile();
    });
    const label = el("label");
    label.append(box, title);
    return label;
  });
}

psettings.addEventListener("toggle", () => {
  if (!psettings.open) return;
  ppanel.replaceChildren(
    el("p", "", "Blocs affichés"),
    ...profileToggles(),
    el("hr"),
    button("Réorganiser", () => {
      psettings.open = false;
      setEditing(true);
    }),
  );
});

// --- Clusters ------------------------------------------------------------

// Carte des postes, d'après Intra+ de SyanCode :
// https://gist.github.com/SyanCode/937a019be36ad02eab17a813a9e3e675
const TARDIS_URL = "https://groxy.prod.42.tech/tardis/campuses";
const PICTURES_URL = "https://groxy.prod.42.tech/whois/v1/user";
const CLUSTERS_HASH = "#clusters";
const CLUSTERS_STALE_MS = 45 * 1000; // rouvrir la page recharge au-delà
const CLUSTERS_REFRESH_MS = 2 * 60 * 1000;
const SEAT = 38; // px
const SEAT_STEP = 44; // px
const NAV_LINK = "flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-start text-sm min-h-9 outline-none transition-colors hover:bg-black/5 dark:hover:bg-white/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";
const NAV_IDLE = "text-brand-900/70 dark:text-white/80";
const NAV_ACTIVE = "bg-black/5 font-medium text-brand-950 dark:bg-white/8 dark:text-white";
const CARD = "flex flex-col border bg-white/4 text-brand-950 border-brand-900/20 dark:text-white dark:border-white/8 w-full rounded-xs rounded-ss-3xl overflow-hidden";
const BUTTON = "inline-flex items-center justify-center whitespace-nowrap select-none font-medium uppercase tracking-wide rounded-button border hover:cursor-pointer bg-(--btn-light-bg) border-(--btn-light-border) text-(--btn-light-text) hover:bg-(--btn-light-hover-bg) hover:border-(--btn-light-hover-border) hover:text-(--btn-light-hover-text) h-7 px-2 text-xs";

function gridIcon(size) {
  const icon = svg("svg", {
    width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
  });
  icon.append(
    svg("rect", { width: 18, height: 18, x: 3, y: 3, rx: 2 }),
    svg("path", { d: "M3 9h18M3 15h18M9 3v18M15 3v18" }),
  );
  return icon;
}

function lightButton(text, onClick) {
  const node = button(text, onClick, BUTTON);
  node.dataset.color = "neutral";
  node.dataset.variant = "light";
  return node;
}

// Le plan donne la position des postes, la présence dit qui y est assis.
async function loadClusters() {
  const me = await fetchMe();
  const campus = me.campuses?.map((c) => c?.id ?? c?.slug ?? c)[0];
  if (!campus) throw new Error("campus inconnu");
  const base = `${TARDIS_URL}/${encodeURIComponent(campus)}`;
  const layouts = Object.entries(await fetchJson(`${base}/layouts`)).filter(([, l]) => l?.seats?.length);
  const clusters = await Promise.all(layouts.map(async ([id, { name, seats }]) => {
    const presence = await optional(fetchJson(`${base}/clusters/${encodeURIComponent(id)}/presence`));
    return {
      id,
      name: name || id.toUpperCase(),
      known: Boolean(presence.seats),
      seats: seats.map(({ host, x, y }) => {
        const taken = presence.seats?.[host];
        return { host, x, y, user: taken?.state === "on" ? taken.user : null };
      }),
    };
  }));
  clusters.sort((a, b) => a.id.localeCompare(b.id, "fr", { numeric: true }));
  return { login: String(me.username ?? "").toLowerCase(), campus, clusters };
}

// Une rangée tous les pas, allées réduites à 1,6 pas au plus.
function compactAxis(values, unit) {
  const positions = new Map();
  let position = 0;
  let previous = null;
  let anchor = null;
  for (const value of [...new Set(values)].sort((a, b) => a - b)) {
    if (anchor === null) anchor = value;
    if (value - anchor > unit * 0.35) {
      position += Math.min((value - previous) / unit, 1.6);
      anchor = value;
    }
    positions.set(value, position);
    previous = value;
  }
  return positions;
}

// Plan à l'horizontale (r1 à gauche), retourné verticalement : s1 en bas.
function seatPositions(seats) {
  const span = (values) => Math.max(...values) - Math.min(...values);
  const upright = span(seats.map((s) => s.y)) > span(seats.map((s) => s.x));
  const points = seats.map(({ x, y }) => (upright ? { x: y, y: x } : { x, y }));
  const nearest = points
    .map((p, i) => Math.min(...points.map((q, j) => (i === j ? Infinity : Math.hypot(p.x - q.x, p.y - q.y)))))
    .sort((a, b) => a - b)[Math.floor(points.length / 2)];
  const unit = Number.isFinite(nearest) && nearest > 0 ? nearest : 1;
  const xs = compactAxis(points.map((p) => p.x), unit);
  const ys = compactAxis(points.map((p) => p.y), unit);
  const bottom = Math.max(...ys.values());
  const placed = points.map((p) => ({ x: xs.get(p.x) * SEAT_STEP + 8, y: (bottom - ys.get(p.y)) * SEAT_STEP + 8 }));
  return {
    placed,
    width: Math.max(...placed.map((p) => p.x)) + SEAT + 8,
    height: bottom * SEAT_STEP + SEAT + 16,
  };
}

const loginOf = (seat) => String(seat.user?.username ?? "").toLowerCase();

function seatNode(seat, { x, y }, me) {
  const login = loginOf(seat);
  const node = el("a", "mk-seat");
  node.style.cssText = `left:${x}px;top:${y}px;width:${SEAT}px;height:${SEAT}px`;
  node.title = `${seat.host} · ${login || "libre"}`;
  node.dataset.host = seat.host.toLowerCase();
  node.draggable = false; // sinon glisser le plan emporte le lien
  if (!login) {
    node.append(el("span", "", seat.host.match(/r\d+[sp]\d+$/i)?.[0] ?? seat.host));
    return node;
  }
  node.classList.add("mk-taken");
  node.classList.toggle("mk-mine", login === me);
  node.href = `/student/users/${encodeURIComponent(login)}`;
  const picture = el("img");
  picture.alt = "";
  picture.loading = "lazy";
  picture.draggable = false;
  picture.addEventListener("error", () => picture.remove());
  picture.src = seat.user.profilePictureUrl || `${PICTURES_URL}/${encodeURIComponent(seat.user.id)}/picture`;
  node.append(picture, el("b", "", login.slice(0, 9)));
  return node;
}

const planViews = new Map(); // cluster -> { x, y, z }, gardé entre deux actualisations

// Molette, boutons ou pincement pour zoomer, glisser pour se déplacer.
function planNode(cluster, me) {
  const { placed, width, height } = seatPositions(cluster.seats);
  const plan = el("div", "mk-plan");
  const seats = el("div", "mk-seats");
  seats.style.cssText = `width:${width}px;height:${height}px`;
  seats.append(...cluster.seats.map((seat, i) => seatNode(seat, placed[i], me)));

  let view = planViews.get(cluster.id);
  const apply = () => { seats.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`; };
  const move = (next) => {
    view = next;
    planViews.set(cluster.id, view);
    apply();
  };
  // Sans zoom choisi, le plan suit la largeur de la page.
  const fit = () => {
    if (!plan.clientWidth) return;
    const free = plan.clientWidth - 48; // place des boutons de zoom
    const z = clamp(free / width, 0.7, 1.6);
    plan.style.height = `${Math.round(clamp(height * z + 12, 140, Math.max(140, innerHeight * 0.75)))}px`;
    if (planViews.has(cluster.id)) return apply();
    view = {
      z,
      x: Math.max(0, (free - width * z) / 2),
      y: Math.max(6, (plan.clientHeight - height * z) / 2),
    };
    apply();
  };
  const zoomAt = (factor, x, y) => {
    const z = clamp(view.z * factor, 0.2, 5);
    const ratio = z / view.z;
    move({ z, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio });
  };
  const zoomButton = (text, title, onClick) => {
    const node = button(text, onClick);
    node.title = title;
    return node;
  };
  const zoomCenter = (factor) => zoomAt(factor, plan.clientWidth / 2, plan.clientHeight / 2);
  const zoom = el("div", "mk-planzoom");
  zoom.append(
    zoomButton("+", "Zoomer", () => zoomCenter(1.25)),
    zoomButton("−", "Dézoomer", () => zoomCenter(0.8)),
    zoomButton("⤢", "Taille d'origine", () => {
      planViews.delete(cluster.id);
      fit();
    }),
  );

  plan.addEventListener("wheel", (event) => {
    event.preventDefault();
    const rect = plan.getBoundingClientRect();
    zoomAt(Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0015)), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });

  const pointers = new Map();
  let pinch = null;
  let moved = 0;
  plan.addEventListener("pointerdown", (event) => {
    if (event.button || event.target.closest(".mk-planzoom")) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    pinch = null;
    moved = 0;
  });
  plan.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved <= 5) return; // un clic qui tremble reste un clic
    plan.classList.add("mk-grabbing");
    plan.setPointerCapture(event.pointerId);
    if (pointers.size < 2) return move({ ...view, x: view.x + dx, y: view.y + dy });
    const [a, b] = [...pointers.values()];
    const rect = plan.getBoundingClientRect();
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) zoomAt(distance / pinch, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
    pinch = distance;
  });
  // pointerleave : souris relâchée hors du plan avant que le glissement ne commence
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    plan.addEventListener(type, (event) => {
      pointers.delete(event.pointerId);
      pinch = null;
      if (!pointers.size) setTimeout(() => plan.classList.remove("mk-grabbing"));
    });
  }

  plan.append(zoom, seats);
  new ResizeObserver(fit).observe(plan);
  return plan;
}

const clusters = el("div");
clusters.id = "mk-clusters";
const clustersSubtitle = el("p", MUTED, "Qui est assis où");
const clustersSummary = el("div", "flex flex-wrap items-center gap-x-5 gap-y-2 text-sm");
const clustersSearch = el("input");
clustersSearch.type = "search";
clustersSearch.placeholder = "Poste (ex. c1r3s5)…";
clustersSearch.setAttribute("aria-label", "Chercher un poste");
const clustersNotFound = el("p", MUTED);
const clustersBody = el("div", "flex flex-col gap-4");
let clustersData = null;
let clustersAt = 0;
let clustersLoading = false;

{
  const head = el("div", `${CARD} p-6`);
  const row = el("div", "flex flex-wrap items-center gap-3");
  const icon = el("div", "inline-flex size-12 items-center justify-center rounded-sm rounded-ss-xl bg-brand-900/6 dark:bg-white/8");
  icon.append(gridIcon(24));
  const titles = el("div", "flex flex-1 flex-col gap-1");
  titles.append(el("h1", "font-mono text-3xl font-semibold tracking-tight", "Clusters"), clustersSubtitle);
  row.append(icon, titles, lightButton("Fermer", closeClusters));
  head.append(row);

  const card = el("div", `${CARD} p-4 gap-3`);
  const bar = el("div", "flex flex-wrap items-center gap-x-5 gap-y-2");
  bar.append(clustersSummary, clustersSearch, lightButton("Actualiser", refreshClusters));
  const legend = el("div", "flex flex-wrap gap-3 text-xs text-brand-900/70 dark:text-white/80");
  for (const [text, color] of [["occupé", "var(--color-brand-500, #6388e3)"], ["toi", "var(--color-green-500, #22c55e)"]]) {
    const entry = el("span");
    const dot = el("i", "mk-dot");
    dot.style.background = color;
    entry.append(dot, text);
    legend.append(entry);
  }
  legend.append(el("span", "", "Molette ou + / − pour zoomer, glisser pour te déplacer."));
  card.append(bar, clustersNotFound, clustersBody, legend);
  clusters.append(head, card);
}

const share = (part, total) => (total ? Math.round((100 * part) / total) : 0);

// « <b>12</b>/100 occupés » : le nombre en gras, la suite normale.
function countNode(count, text) {
  const node = el("span", "text-sm");
  node.append(el("b", "", String(count)), text);
  return node;
}

function renderClusters() {
  const { login, campus, clusters: list } = clustersData;
  const seats = list.flatMap((c) => c.seats);
  const taken = seats.filter((s) => s.user).length;
  const mine = login && seats.find((s) => loginOf(s) === login);
  clustersSubtitle.textContent = `Qui est assis où · ${campus.charAt(0).toUpperCase()}${campus.slice(1)} · un clic sur un poste ouvre le profil`;
  clustersSummary.replaceChildren(countNode(taken, `/${seats.length} postes occupés (${share(taken, seats.length)} %)`));
  if (mine) {
    const you = el("span", "", "Toi : ");
    you.append(el("span", "mk-you", mine.host));
    clustersSummary.append(you);
  }
  clustersSummary.append(el("span", MUTED, `Mis à jour ${new Date(clustersAt).toLocaleTimeString("fr", { hour: "2-digit", minute: "2-digit" })}`));
  clustersBody.replaceChildren(...list.map((cluster) => {
    const count = cluster.seats.filter((s) => s.user).length;
    const percent = share(count, cluster.seats.length);
    const title = el("div", "flex items-baseline gap-3");
    title.append(el("h3", "font-mono text-xl font-semibold", cluster.name));
    if (cluster.known) {
      const bar = el("span", "mk-occupancy");
      const fill = el("i");
      fill.style.width = `${percent}%`;
      bar.append(fill);
      title.append(countNode(count, `/${cluster.seats.length} occupés · ${percent} %`), bar);
    } else {
      title.append(el("span", MUTED, "présence indisponible"));
    }
    const box = el("div", "flex flex-col gap-2");
    box.append(title, planNode(cluster, login));
    return box;
  }));
  if (!list.length) clustersBody.append(el("p", MUTED, "Aucun cluster trouvé."));
  searchSeat(false);
}

function searchSeat(scroll) {
  const query = clustersSearch.value.trim().toLowerCase();
  let first = null;
  for (const node of clustersBody.querySelectorAll(".mk-seat")) {
    const hit = Boolean(query) && node.dataset.host.includes(query);
    node.classList.toggle("mk-hit", hit);
    if (hit) first ??= node;
  }
  clustersNotFound.textContent = query && clustersData && !first ? `Aucun poste « ${query} ».` : "";
  clustersNotFound.hidden = !clustersNotFound.textContent;
  if (scroll) first?.closest(".mk-plan").scrollIntoView({ block: "center", behavior: "smooth" });
}
clustersSearch.addEventListener("input", () => searchSeat(true));
searchSeat(false);

async function refreshClusters() {
  if (clustersLoading) return;
  clustersLoading = true;
  if (!clustersData) clustersBody.replaceChildren(el("p", MUTED, "Chargement…"));
  try {
    clustersData = await loadClusters();
    clustersAt = Date.now();
    renderClusters();
  } catch (error) {
    // Un plan déjà affiché reste en place, avec l'heure de sa dernière mise à jour.
    console.error("[42monkey] clusters :", error);
    if (!clustersData) clustersBody.replaceChildren(el("p", MUTED, `Clusters indisponibles (${error.message}).`));
  } finally {
    clustersLoading = false;
  }
}

function closeClusters() {
  history.pushState(history.state, "", location.pathname + location.search);
  mountClusters();
}

const clustersNav = el("li");
clustersNav.id = "mk-nav-clusters";
const clustersLink = el("a");
clustersLink.href = CLUSTERS_HASH;
clustersLink.title = "Clusters : qui est assis où";
{
  const icon = el("span", "flex shrink-0");
  icon.append(gridIcon(20));
  clustersLink.append(icon, el("span", "min-w-0 flex-1 truncate sidebar-rail:sr-only", "Clusters"));
  const row = el("div", "flex items-stretch gap-1");
  row.append(clustersLink);
  const box = el("div");
  box.append(row);
  clustersNav.append(box);
}

// La page vit derrière #clusters : celle de l'intra reste dessous, seulement masquée.
function mountClusters() {
  const campus = document.querySelector('aside a[href="/student/campus"]')?.closest("li");
  if (campus && campus.nextElementSibling !== clustersNav) campus.after(clustersNav);
  const main = document.querySelector("main");
  const open = location.hash === CLUSTERS_HASH && Boolean(main);
  clustersLink.className = `${NAV_LINK} ${open ? NAV_ACTIVE : NAV_IDLE}`;
  if (open) clustersLink.setAttribute("aria-current", "page");
  else clustersLink.removeAttribute("aria-current");
  root.toggleAttribute("data-mk-clusters", open);
  if (!open) return clusters.remove();
  if (clusters.parentElement === main) return;
  if (isEditing()) setEditing(false);
  main.append(clusters);
  main.scrollTop = 0;
  if (Date.now() - clustersAt > CLUSTERS_STALE_MS) refreshClusters();
}
addEventListener("hashchange", mountClusters);
addEventListener("popstate", mountClusters);
// Un lien de l'intra vers la page déjà affichée dessous ne change que l'adresse.
window.navigation?.addEventListener("currententrychange", mountClusters);
setInterval(() => {
  if (clusters.isConnected && !document.hidden) refreshClusters();
}, CLUSTERS_REFRESH_MS);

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
  if (!tileStyle.isConnected) style.after(tileStyle);
  if (document.body && !settings.isConnected) document.body.append(settings, editBar);
  scheduleTiles();
  scheduleProfile();
  mountClusters();
  const column = document.querySelector('[data-tour="home-todo"], [data-tour="home-wins"]')?.parentElement;
  if (!column || presence.section.parentElement === column) return;
  column.prepend(presence.section, reviews.section);
  refreshModules();
}

applyHidden(hiddenAtStart);
applyProfile();
new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
mount();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && presence.section.isConnected) refreshModules();
});

})();
