// ==UserScript==
// @name         42monkey
// @namespace    42monkey
// @version      1.6.1
// @description  Masque des blocs de l'accueil de l'intra 42 et ajoute présence, ratio de reviews, tuiles et thèmes.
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

#mk-settings { position: fixed; right: 16px; bottom: 16px; z-index: 50; color: #fff; font-size: 14px; }
html:not(:has([data-tour="home-wins"])) #mk-settings { display: none; }
#mk-settings summary {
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
#mk-settings .mk-panel {
  position: absolute;
  right: 0;
  bottom: 44px;
  width: max-content;
  padding: 10px 14px;
  border: 1px solid #ffffff26;
  border-radius: 8px;
  background: var(--color-brand-900, #0a1e41);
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
#mk-settings .mk-available { background: var(--color-brand-500, #6388e3); font-weight: 700; }
#mk-settings input { margin: 0; accent-color: var(--color-brand-500, #6388e3); }
#mk-settings button, #mk-editbar button {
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
#mk-settings button { width: 100%; margin-top: 8px; }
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
html[data-mk-edit]:has([data-tour="home-wins"]) #mk-editbar { display: flex; }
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

// --- Tuiles --------------------------------------------------------------

// Les blocs appartiennent à React : on ne les déplace jamais dans le DOM, tout passe par le CSS.
const SELECTORS = Object.fromEntries([...LEFT, ...RIGHT].map((name) => [
  name, name in MODULES ? `#mk-${name}` : `[data-tour="home-${name}"]`,
]));
const root = document.documentElement;
const wide = matchMedia("(min-width: 1024px)");
const tileStyle = el("style");
const observed = new Map();
const animations = new Map();
let layout = loadLayout(); // null = disposition d'origine
let grid = null;
let drag = null;
let frame = 0;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toRows = (height) => Math.ceil((height + GAP) / ROW);
const isEditing = () => root.hasAttribute("data-mk-edit");

function loadLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY));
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
    const tile = source[name] ?? (LEFT.includes(name)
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

function findGrid() {
  const block = document.querySelector('[data-tour="home-todo"], [data-tour="home-wins"]');
  grid = block?.parentElement?.parentElement ?? null;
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
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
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
  localStorage.removeItem(LAYOUT_KEY);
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
