import { bidsLabel, budgetLabel, clockTime, placeLabel, relativeTime } from "../lib/format.js";
import { MSG } from "../lib/messages.js";
import { sampleJob, sampleProposal } from "../lib/sample.js";
import { cleanText } from "../lib/text.js";

const ICONS = {
  clock: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8v4.5l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  cash: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="10" r="2.1" fill="currentColor"/></svg>',
  people: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 19.2c1-3.2 3.2-4.7 6.5-4.7s5.5 1.5 6.5 4.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  tag: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 12.2 11.8 4.4H19v7.2L11.2 19.4 4 12.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="15.2" cy="8.8" r="1.1" fill="currentColor"/></svg>'
};

const params = new URLSearchParams(location.search);
const demo = params.has("demo");
const titleEl = document.querySelector("#title");
const metaEl = document.querySelector("#meta");
const statsEl = document.querySelector("#stats");
const skillsEl = document.querySelector("#skills");
const descriptionEl = document.querySelector("#description");
const toggleDesc = document.querySelector("#toggleDesc");
  const moreEl = document.querySelector("#more");
  const sentTodayEl = document.querySelector("#sentToday");
const clockEl = document.querySelector("#clock");
const saveBtn = document.querySelector("#save");
const urgentEl = document.querySelector("#urgent");
const generateBtn = document.querySelector("#generate");
const generateLabel = document.querySelector("#generateLabel");
const proposalEl = document.querySelector("#proposal");
const proposalText = document.querySelector("#proposalText");
const proposalError = document.querySelector("#proposalError");
const proposalStatus = document.querySelector("#proposalStatus");
const wordsEl = document.querySelector("#words");
const demoNote = document.querySelector("#demoNote");
const sendBtn = document.querySelector("#sendTg");

let job = null;
let busy = false;
let openaiReady = false;
let telegramReady = false;
let saveTimer = 0;

function inExtension() {
  return typeof chrome !== "undefined" && !!chrome.runtime?.id;
}

function chip(icon, text) {
  const span = document.createElement("span");
  span.className = "chip";
  span.innerHTML = icon;
  span.append(document.createTextNode(text));
  return span;
}

function fill(parent, nodes) {
  parent.replaceChildren(...nodes);
}

function wordCount(text) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length ? `${words.length} words` : "";
}

function setSaved(saved) {
  saveBtn.classList.toggle("is-saved", saved);
  saveBtn.setAttribute("aria-pressed", saved ? "true" : "false");
  saveBtn.setAttribute("aria-label", saved ? "Unsave job" : "Save job");
}

function setError(message) {
  proposalError.hidden = !message;
  proposalError.textContent = message || "";
}

function setStatus(message) {
  proposalStatus.textContent = message || "";
}

function showProposal(text) {
  proposalEl.hidden = false;
  proposalText.value = text || "";
  wordsEl.textContent = wordCount(proposalText.value);
  generateLabel.textContent = "Regenerate proposal";
  demoNote.hidden = !demo;
  sendBtn.disabled = !telegramReady && !demo;
  proposalEl.scrollIntoView({ block: "nearest" });
}

function hideProposal() {
  proposalEl.hidden = true;
  proposalText.value = "";
  generateLabel.textContent = "Generate proposal";
}

function updateClamp() {
  const overflow = descriptionEl.scrollHeight > descriptionEl.clientHeight + 2;
  toggleDesc.hidden = !overflow && !descriptionEl.classList.contains("is-open");
}

function render(next, flags = {}) {
  job = next;
  openaiReady = !!flags.openaiReady;
  telegramReady = !!flags.telegramReady;
  document.title = next.title || "New Freelancer job";
  titleEl.textContent = next.title;
  urgentEl.hidden = !next.urgent;
  const place = placeLabel(next);
  fill(metaEl, [
    chip(ICONS.clock, relativeTime(next.submitted)),
    chip(ICONS.cash, budgetLabel(next)),
    place ? chip(ICONS.pin, place) : null,
    next.rating != null ? chip(ICONS.people, `${Number(next.rating).toFixed(1)} / 5`) : null
  ].filter(Boolean));
  fill(statsEl, [chip(ICONS.people, bidsLabel(next))]);
  if (next.skills?.length) {
    skillsEl.hidden = false;
    fill(skillsEl, [chip(ICONS.tag, next.skills.join(", "))]);
  } else {
    skillsEl.hidden = true;
  }
  descriptionEl.textContent = cleanText(next.description) || "No description provided.";
  descriptionEl.classList.remove("is-open");
  toggleDesc.textContent = "Show more";
  requestAnimationFrame(updateClamp);
  const when = next.foundAt || Date.now();
  clockEl.textContent = clockTime(when);
  clockEl.dateTime = new Date(when).toISOString();
  setSaved(!!next.saved);
  const extra = Number(params.get("extra") || 0);
  moreEl.hidden = !(extra > 0);
  moreEl.textContent = extra > 0 ? `+${extra} more in the extension` : "";
  const today = Number(flags.sentToday) || 0;
  sentTodayEl.hidden = today <= 0;
  sentTodayEl.textContent = today > 0 ? `Sent today: ${today}` : "";
  if (next.proposal) showProposal(next.proposal);
  else hideProposal();
}

async function load() {
  if (demo || !inExtension()) {
    render(sampleJob, { openaiReady: false, telegramReady: false, sentToday: 1 });
    if (params.get("generate") === "1") onGenerate();
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: MSG.GET_JOB, jobId: params.get("id") });
  if (!response?.ok) {
    titleEl.textContent = "Job unavailable";
    descriptionEl.textContent = response?.error || "Could not load this job.";
    generateBtn.disabled = true;
    document.querySelector("#open").disabled = true;
    return;
  }
  render(response.job, response);
  chrome.runtime.sendMessage({ type: MSG.MARK_READ, jobId: response.job.id });
  if (params.get("generate") === "1" && !response.job.proposal) onGenerate();
}

async function onGenerate() {
  if (!job || busy) return;
  if (inExtension() && !demo && !openaiReady) {
    setError("Add an OpenAI API key in Settings.");
    proposalEl.hidden = false;
    return;
  }
  busy = true;
  generateBtn.disabled = true;
  generateLabel.textContent = "Writing proposal…";
  setError("");
  setStatus("");
  try {
    let text = sampleProposal;
    if (inExtension() && !demo) {
      const response = await chrome.runtime.sendMessage({ type: MSG.GENERATE, jobId: job.id });
      if (!response?.ok) throw new Error(response?.error || "Could not write the proposal.");
      text = response.text;
      job.proposal = text;
    }
    showProposal(text);
  } catch (error) {
    proposalEl.hidden = false;
    setError(error.message || "Could not write the proposal.");
    generateLabel.textContent = job.proposal ? "Regenerate proposal" : "Generate proposal";
  } finally {
    busy = false;
    generateBtn.disabled = false;
  }
}

async function copyProposal() {
  const text = proposalText.value.trim();
  if (!text) {
    setError("Write a proposal first.");
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    proposalText.select();
    document.execCommand("copy");
  }
  setStatus("Copied.");
  setError("");
}

async function sendProposal() {
  const text = proposalText.value.trim();
  if (!text) {
    setError("Write a proposal first.");
    return;
  }
  if (!inExtension() || demo) {
    setStatus("Telegram sends when this card runs inside the extension.");
    return;
  }
  if (!telegramReady) {
    setError("Add a Telegram bot token and chat id in Settings.");
    return;
  }
  sendBtn.disabled = true;
  setStatus("Sending…");
  setError("");
  try {
    const response = await chrome.runtime.sendMessage({
      type: MSG.SEND_PROPOSAL,
      jobId: job.id,
      text
    });
    if (!response?.ok) throw new Error(response?.error || "Telegram did not accept the proposal.");
    setStatus("Sent to Telegram.");
  } catch (error) {
    setStatus("");
    setError(error.message || "Could not reach Telegram.");
  } finally {
    sendBtn.disabled = false;
  }
}

document.querySelector("#close").addEventListener("click", () => {
  window.close();
  document.querySelector(".stage").hidden = true;
});

document.querySelector("#open").addEventListener("click", () => {
  if (!job?.url) return;
  if (inExtension() && !demo) chrome.tabs.create({ url: job.url });
  else window.open(job.url, "_blank", "noopener");
});

generateBtn.addEventListener("click", onGenerate);
document.querySelector("#regen").addEventListener("click", onGenerate);
document.querySelector("#copy").addEventListener("click", copyProposal);
sendBtn.addEventListener("click", sendProposal);

toggleDesc.addEventListener("click", () => {
  const open = descriptionEl.classList.toggle("is-open");
  toggleDesc.textContent = open ? "Show less" : "Show more";
});

saveBtn.addEventListener("click", async () => {
  if (!job) return;
  if (!inExtension() || demo) {
    job.saved = !job.saved;
    setSaved(job.saved);
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: MSG.TOGGLE_SAVED, jobId: job.id });
  if (response?.ok) {
    job.saved = response.saved;
    setSaved(response.saved);
  }
});

proposalText.addEventListener("input", () => {
  wordsEl.textContent = wordCount(proposalText.value);
  if (!inExtension() || demo || !job) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    chrome.runtime.sendMessage({ type: MSG.SAVE_PROPOSAL, jobId: job.id, text: proposalText.value });
  }, 400);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") document.querySelector("#close").click();
});

load().catch((error) => {
  titleEl.textContent = "Could not open this job";
  descriptionEl.textContent = error.message || "Try again from the extension popup.";
});
