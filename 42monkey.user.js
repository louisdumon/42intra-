// ==UserScript==
// @name         42monkey
// @namespace    42monkey
// @version      1.1.2
// @description  Masque des blocs de l'accueil de l'intra 42 et ajoute un bloc présence.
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
const BLOCKS = {
  presence: "Présence",
  todo: "Action required",
  wins: "Wins",
  "coming-up": "Coming up",
  suggestions: "Suggestions",
  wip: "In progress",
  hero: "Bannière d'accueil",
};

const CSS_TEXT = `
/* data-mk-hide est posé sur <html> par applyHidden() */
html[data-mk-hide~="coming-up"] [data-tour="home-coming-up"],
html[data-mk-hide~="suggestions"] [data-tour="home-suggestions"],
html[data-mk-hide~="wip"] [data-tour="home-wip"],
html[data-mk-hide~="todo"] [data-tour="home-todo"],
html[data-mk-hide~="wins"] [data-tour="home-wins"],
html[data-mk-hide~="presence"] #mk-presence,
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

#mk-presence { display: flex; flex-direction: column; gap: 1rem; width: 100%; }
#mk-presence p { margin: 0; }
#mk-presence .mk-title { margin: 0; font-size: 1rem; font-weight: 700; }
#mk-presence .mk-card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 1rem;
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: var(--radius-card, 8px);
  background: color-mix(in srgb, currentColor 4%, transparent);
  font-size: 0.875rem;
}
#mk-presence .mk-body { display: flex; flex-direction: column; gap: 0.25rem; }
#mk-presence .mk-week { margin-top: 0.5rem; }
#mk-presence .mk-bar {
  height: 8px;
  margin: 0.25rem 0;
  overflow: hidden;
  border-radius: 4px;
  background: color-mix(in srgb, currentColor 15%, transparent);
}
#mk-presence .mk-bar > div { height: 100%; border-radius: 4px; background: #6388e3; }
#mk-presence .mk-goal { margin-top: 0.5rem; font-size: 0.75rem; }
#mk-presence .mk-goal summary { list-style: none; cursor: pointer; }
#mk-presence .mk-goal label { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.5rem; }
#mk-presence .mk-goal input {
  width: 5rem;
  padding: 0.25rem 0.5rem;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 4px;
  background: transparent;
  color: inherit;
}
#mk-presence .mk-muted { opacity: 0.65; }
#mk-presence .mk-total { font-size: 2rem; font-weight: 700; line-height: 1.2; }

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
#mk-settings input { margin: 0; accent-color: #6388e3; }
`;

const API = "https://groxy.prod.42.tech/chronos2/learners/attendances/me";
const REFRESH_MS = 5 * 60 * 1000;
const LEFT = ["coming-up", "suggestions", "wip"];
const RIGHT = ["presence", "todo", "wins"];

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

// --- Bloc présence -------------------------------------------------------

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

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
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const card = el("section");
card.id = "mk-presence";
const box = el("div", "mk-card");
const body = el("div", "mk-body");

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

box.append(body, goalBox);
card.append(el("h2", "mk-title", "Présence"), box);

let attendance = null;
goalInput.addEventListener("input", () => {
  localStorage.setItem(GOAL_KEY, goalInput.value);
  if (attendance) showAttendance(attendance);
});

// Semaine en cours, du lundi au dimanche ; aujourd'hui compte dans les jours restants.
function goalNodes(days, today) {
  const goal = (Number(goalInput.value) || 0) * 3600;
  if (goal <= 0) return [];
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(today, -weekday);
  const done = secondsBetween(days, monday, addDays(monday, 6));
  const daysLeft = 7 - weekday;
  const toMinute = (seconds) => Math.ceil(seconds / 60) * 60;
  const remaining = toMinute(Math.max(0, goal - done));

  const bar = el("div", "mk-bar");
  const fill = el("div");
  fill.style.width = `${Math.min(100, (done / goal) * 100)}%`;
  bar.append(fill);
  const nodes = [el("p", "mk-week", `Cette semaine : ${formatHours(done)} / ${formatHours(goal)}`), bar];
  if (remaining === 0) return [...nodes, el("p", "mk-muted", "Objectif atteint 🎉")];
  const left = daysLeft > 1 ? `${daysLeft} jours restants` : "dernier jour";
  return [
    ...nodes,
    el("p", "mk-muted", `Encore ${formatHours(remaining)} · ${left}, aujourd'hui compris`),
    el("p", "", `Moyenne : ${formatHours(toMinute(remaining / daysLeft))} / jour`),
  ];
}

function showMessage(text) {
  body.replaceChildren(el("p", "mk-muted", text));
}

function showAttendance(data) {
  attendance = data;
  const { days, timezone } = data;
  const today = todayIn(timezone);
  const [year, month] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prefix = today.slice(0, 8);
  const seconds = secondsBetween(days, `${prefix}01`, `${prefix}${lastDay}`);
  const monthName = new Intl.DateTimeFormat("fr", { month: "long", timeZone: "UTC" })
    .format(new Date(`${today}T00:00:00Z`));

  body.replaceChildren(
    el("p", "mk-muted", `Du 1er au ${lastDay} ${monthName}`),
    el("p", "mk-total", formatHours(seconds)),
    ...goalNodes(days, today),
  );
}

let lastAttempt = 0;

async function refresh() {
  if (Date.now() - lastAttempt < REFRESH_MS) return;
  lastAttempt = Date.now();
  try {
    const res = await fetch(API, { credentials: "include" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    showAttendance(JSON.parse(await res.text()));
  } catch (error) {
    console.error("[42monkey] présence :", error);
    showMessage(`Présence indisponible (${error.message}). Recharge la page.`);
  }
}

// --- Réglages ------------------------------------------------------------

const settings = el("details");
settings.id = "mk-settings";
const summary = el("summary", "", "⚙");
summary.title = "42monkey : blocs affichés";
const panel = el("div", "mk-panel");
settings.append(summary, panel);

const hiddenAtStart = loadHidden();
const boxes = Object.entries(BLOCKS).map(([name, title]) => {
  const box = el("input");
  box.type = "checkbox";
  box.name = name;
  box.checked = !hiddenAtStart.includes(name);
  const label = el("label");
  label.append(box, title);
  panel.append(label);
  return box;
});
panel.addEventListener("change", () => {
  const hidden = boxes.filter((b) => !b.checked).map((b) => b.name);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(hidden));
  applyHidden(hidden);
});

// --- Montage -------------------------------------------------------------

const style = el("style");
style.textContent = CSS_TEXT;

// L'intra est une SPA : le bloc est replacé à chaque retour sur l'accueil.
function mount() {
  if (!style.isConnected) (document.head ?? document.documentElement).append(style);
  if (document.body && !settings.isConnected) document.body.append(settings);
  const column = document.querySelector('[data-tour="home-todo"], [data-tour="home-wins"]')?.parentElement;
  if (!column || card.parentElement === column) return;
  column.prepend(card);
  refresh();
}

applyHidden(hiddenAtStart);
showMessage("Chargement…");
new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
mount();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && card.isConnected) refresh();
});

})();
