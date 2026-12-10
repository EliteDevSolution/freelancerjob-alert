import { bidsLabel, budgetLabel, clockStamp, placeLabel, relativeTime } from "../lib/format.js";
import { MSG } from "../lib/messages.js";
import { sampleJobs } from "../lib/sample.js";
import { intervalLabel } from "../lib/settings.js";
import { sentTodayCount } from "../lib/day.js";

const enabledEl = document.querySelector("#enabled");
const statusLine = document.querySelector("#statusLine");
const errorLine = document.querySelector("#errorLine");
const warnLine = document.querySelector("#warnLine");
const integration = document.querySelector("#integration");
const list = document.querySelector("#list");
const empty = document.querySelector("#empty");
const hint = document.querySelector("#hint");
const markRead = document.querySelector("#markRead");
const checkBtn = document.querySelector("#check");
const scanBtn = document.querySelector("#scan");

let jobs = [];
let filter = "all";
let preview = false;

function inExtension() {
  return typeof chrome !== "undefined" && !!chrome.runtime?.id;
}

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function statusText(meta, settings) {
  const every = `Every ${intervalLabel(settings?.pollSeconds)}. `;
  const when = clockStamp(meta.lastCheck);
  if (!meta.lastCheck) return `${every}Waiting for the first check.`;
  if (meta.lastRun === "seed") return `${every}Last check ${when}. Existing projects were marked seen.`;
  if (meta.lastRun === "scan") {
    const count = meta.lastNewCount || 0;
    return `${every}Last scan ${when}. ${count} current match${count === 1 ? "" : "es"}.`;
  }
  const count = meta.lastNewCount || 0;
  return count
    ? `${every}Last check ${when}. ${count} new match${count === 1 ? "" : "es"}.`
    : `${every}Last check ${when}. No new matches.`;
}

function render(state) {
  const settings = state.settings || {};
  jobs = state.jobs || [];
  enabledEl.checked = !!settings.enabled;
  const openai = settings.openaiApiKey ? "OpenAI ready" : "OpenAI key missing";
  const telegram = settings.telegramEnabled
    ? "Telegram on"
    : settings.telegramBotToken
      ? "Telegram off"
      : "Telegram not set";
  integration.textContent = `${openai} · ${telegram}`;
  statusLine.textContent = preview
    ? "Preview with sample jobs. Live checks run inside the extension."
    : statusText(state.meta || {}, settings);
  const today = preview
    ? sentTodayCount(null, jobs)
    : sentTodayCount(state.meta, jobs);
  document.querySelector("#sentToday").textContent = `Sent today: ${today}`;
  errorLine.hidden = !state.meta?.lastError;
  errorLine.textContent = state.meta?.lastError || "";
  warnLine.hidden = !state.meta?.lastWarning;
  warnLine.textContent = state.meta?.lastWarning || "";

  const unread = jobs.some((job) => job.unread);
  markRead.hidden = preview || !unread;
  const noFilters = !settings.keywords && !settings.skills;
  hint.hidden = preview || !noFilters || jobs.length > 0;
  hint.textContent = "No keyword or skill filter is set, so every new project can alert you.";
  paint();
}

function paint() {
  const shown = jobs.filter((job) => (filter === "saved" ? job.saved : true));
  list.replaceChildren();
  if (!shown.length) {
    empty.hidden = false;
    empty.textContent = filter === "saved"
      ? "No saved jobs yet. Use the heart on an alert to keep it."
      : "No matching jobs yet. The first check only marks projects already listed. New ones land here, or use Scan current matches.";
    return;
  }
  empty.hidden = true;
  for (const job of shown) {
    const item = h("li", job.unread ? "job is-unread" : "job");
    item.dataset.id = job.id;
    const main = h("button", "job-main");
    main.dataset.action = "open";
    main.append(
      h("strong", "job-title", job.title),
      h("span", "job-meta", [budgetLabel(job), bidsLabel(job).replace(/ · avg.*/, ""), placeLabel(job), relativeTime(job.submitted)].filter(Boolean).join(" · "))
    );
    if (job.skills?.length) main.append(h("span", "job-skills", job.skills.join(", ")));

    const actions = h("div", "job-actions");
    const open = h("button", "mini", "Open");
    open.dataset.action = "tab";
    const proposal = h("button", "mini", "Proposal");
    proposal.dataset.action = "proposal";
    const heart = h("button", job.saved ? "heart is-saved" : "heart", "♥");
    heart.dataset.action = "save";
    heart.setAttribute("aria-label", job.saved ? "Unsave job" : "Save job");
    actions.append(open, proposal, heart);
    item.append(main, actions);
    list.append(item);
  }
}

async function refresh() {
  if (!inExtension()) return;
  const state = await chrome.runtime.sendMessage({ type: MSG.GET_STATE });
  if (state?.ok) render(state);
}

async function run(type, button, pending, label) {
  if (!inExtension()) return;
  button.disabled = true;
  checkBtn.disabled = true;
  scanBtn.disabled = true;
  button.textContent = pending;
  try {
    const response = await chrome.runtime.sendMessage({ type });
    if (!response?.ok && response?.error) {
      errorLine.hidden = false;
      errorLine.textContent = response.error;
    }
    await refresh();
  } finally {
    button.disabled = false;
    checkBtn.disabled = false;
    scanBtn.disabled = false;
    button.textContent = label;
  }
}

document.querySelectorAll(".chip-btn").forEach((button) => {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;
    document.querySelectorAll(".chip-btn").forEach((item) => item.classList.toggle("is-on", item === button));
    paint();
  });
});

list.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const id = button.closest("[data-id]")?.dataset.id;
  const action = button.dataset.action;
  if (!id || !action) return;
  const job = jobs.find((item) => item.id === id);
  if (!job) return;

  if (!inExtension() || preview) {
    if (action === "tab") window.open(job.url, "_blank", "noopener");
    if (action === "save") {
      job.saved = !job.saved;
      paint();
    }
    if (action === "open" || action === "proposal") {
      location.href = `../notification/notification.html?demo=1${action === "proposal" ? "&generate=1" : ""}`;
    }
    return;
  }

  if (action === "tab") chrome.tabs.create({ url: job.url });
  if (action === "open") chrome.runtime.sendMessage({ type: MSG.OPEN_CARD, jobId: id, generate: false });
  if (action === "proposal") chrome.runtime.sendMessage({ type: MSG.OPEN_CARD, jobId: id, generate: true });
  if (action === "save") {
    await chrome.runtime.sendMessage({ type: MSG.TOGGLE_SAVED, jobId: id });
    await refresh();
  }
});

enabledEl.addEventListener("change", async () => {
  if (!inExtension()) return;
  await chrome.runtime.sendMessage({ type: MSG.SET_ENABLED, enabled: enabledEl.checked });
  await refresh();
});

checkBtn.addEventListener("click", () => run(MSG.POLL, checkBtn, "Checking…", "Check for new jobs"));
scanBtn.addEventListener("click", () => run(MSG.SCAN, scanBtn, "Scanning…", "Scan current matches"));

markRead.addEventListener("click", async () => {
  if (!inExtension()) return;
  await chrome.runtime.sendMessage({ type: MSG.MARK_ALL_READ });
  await refresh();
});

document.querySelector("#settings").addEventListener("click", () => {
  if (inExtension()) chrome.runtime.openOptionsPage();
  else location.href = "../options/options.html";
});

if (inExtension()) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") refresh();
  });
  refresh();
} else {
  preview = true;
  render({
    settings: { enabled: true, openaiApiKey: "", telegramEnabled: false },
    jobs: sampleJobs,
    meta: { lastCheck: Date.now(), lastRun: "scan", lastNewCount: 1, lastError: "", lastWarning: "" }
  });
}
