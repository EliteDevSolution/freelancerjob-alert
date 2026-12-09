import { DEFAULT_SETTINGS, sanitizeSettings } from "./settings.js";

const SEEN_LIMIT = 3000;
const JOB_LIMIT = 50;

function defaultMeta() {
  return {
    initialized: false,
    installedAt: 0,
    lastCheck: 0,
    lastError: "",
    lastWarning: "",
    lastRun: "",
    lastNewCount: 0,
    telegramOffset: 0
  };
}

export function capSeen(ids) {
  const out = [];
  const have = new Set();
  for (const id of ids || []) {
    const key = String(id);
    if (!key || have.has(key)) continue;
    have.add(key);
    out.push(key);
  }
  return out.length > SEEN_LIMIT ? out.slice(-SEEN_LIMIT) : out;
}

export function trimJobs(jobs) {
  return [...(jobs || [])].sort((a, b) => (b.foundAt || 0) - (a.foundAt || 0)).slice(0, JOB_LIMIT);
}

export async function loadAll() {
  const data = await chrome.storage.local.get(["settings", "jobs", "seenIds", "meta"]);
  return {
    settings: sanitizeSettings(data.settings || DEFAULT_SETTINGS),
    jobs: Array.isArray(data.jobs) ? data.jobs : [],
    seenIds: capSeen(data.seenIds || []),
    meta: { ...defaultMeta(), ...(data.meta || {}) }
  };
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({ settings });
}

export async function saveJobs(jobs) {
  await chrome.storage.local.set({ jobs: trimJobs(jobs) });
}

export async function saveSeen(seenIds) {
  await chrome.storage.local.set({ seenIds: capSeen(seenIds) });
}

export async function patchMeta(patch) {
  const data = await chrome.storage.local.get("meta");
  const meta = { ...defaultMeta(), ...(data.meta || {}), ...patch };
  await chrome.storage.local.set({ meta });
  return meta;
}

export async function updateJob(jobId, patch) {
  const data = await chrome.storage.local.get("jobs");
  const id = String(jobId);
  const jobs = (data.jobs || []).map((job) => (job.id === id ? { ...job, ...patch } : job));
  await chrome.storage.local.set({ jobs });
  return jobs.find((job) => job.id === id) || null;
}
