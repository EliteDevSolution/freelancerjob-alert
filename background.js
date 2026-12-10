import { attachClientPlaces, fetchProjects, jobMatches } from "./lib/freelancer.js";
import { MSG } from "./lib/messages.js";
import { generateProposal, pingOpenAI } from "./lib/openai.js";
import { profileFromSettings, sanitizeSettings } from "./lib/settings.js";
import * as db from "./lib/storage.js";
import {
  TELEGRAM_TEST_TEXT,
  answerCallbackQuery,
  findTelegramChat,
  getTelegramUpdates,
  jobAlertText,
  proposalMessage,
  sendTelegram
} from "./lib/telegram.js";
import { addSentToday, sentTodayCount } from "./lib/day.js";

const HOUR = 60 * 60 * 1000;
let tail = Promise.resolve();

function enqueue(task) {
  const run = tail.then(task, task);
  tail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function publishBadge(jobs) {
  const unread = (jobs || []).filter((job) => job.unread).length;
  const text = unread > 9 ? "9+" : unread > 0 ? String(unread) : "";
  try {
    await chrome.action.setBadgeBackgroundColor({ color: "#4f6e30" });
    await chrome.action.setBadgeText({ text });
    await chrome.action.setTitle({
      title: unread ? `Freelancer Job Alert (${unread} new)` : "Freelancer Job Alert"
    });
  } catch {
    // The badge is optional if the action API is unavailable.
  }
}

async function syncAlarm(settings) {
  if (!settings.enabled) {
    await chrome.alarms.clear("poll");
    await chrome.offscreen.closeDocument().catch(() => {});
    return;
  }
  const period = Math.max(1, settings.pollSeconds / 60);
  const existing = await chrome.alarms.get("poll");
  if (!existing || Math.abs(existing.periodInMinutes - period) >= 0.01) {
    await chrome.alarms.clear("poll");
    await chrome.alarms.create("poll", {
      periodInMinutes: period,
      delayInMinutes: Math.min(period, 0.5)
    });
  }
  await ensureRefreshTimer(settings.pollSeconds);
}

async function ensureRefreshTimer(seconds) {
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
    if (!contexts.length) {
      await chrome.offscreen.createDocument({
        url: "offscreen/offscreen.html",
        reasons: ["WORKERS"],
        justification: "Run the Freelancer refresh timer at the interval chosen in settings."
      });
    }
    const message = { type: "set-refresh-interval", ms: seconds * 1000 };
    try {
      await chrome.runtime.sendMessage(message);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await chrome.runtime.sendMessage(message);
    }
  } catch (error) {
    console.error("Refresh timer:", error);
  }
}

async function cardIsOpen() {
  const stored = await chrome.storage.session.get("cardWindowId");
  if (!stored.cardWindowId) return false;
  try {
    await chrome.windows.get(stored.cardWindowId);
    return true;
  } catch {
    await chrome.storage.session.remove("cardWindowId");
    return false;
  }
}

function cardUrl(jobId, generate, extra) {
  const url = new URL(chrome.runtime.getURL("notification/notification.html"));
  url.searchParams.set("id", jobId);
  if (generate) url.searchParams.set("generate", "1");
  if (extra > 0) url.searchParams.set("extra", String(extra));
  return url.href;
}

async function windowPosition(width, height) {
  try {
    const current = await chrome.windows.getLastFocused();
    const areaWidth = current.width || 1280;
    const areaHeight = current.height || 800;
    const nextHeight = Math.min(height, Math.max(520, areaHeight - 80));
    return {
      width,
      height: nextHeight,
      left: Math.max(0, Math.round((current.left || 0) + areaWidth - width - 24)),
      top: Math.max(0, Math.round((current.top || 0) + areaHeight - nextHeight - 40))
    };
  } catch {
    return { width, height };
  }
}

async function openCard(jobId, generate, { focus = true, extra = 0, track = false } = {}) {
  const created = await chrome.windows.create({
    url: cardUrl(jobId, generate, extra),
    type: "popup",
    focused: focus,
    ...(await windowPosition(440, 740))
  });
  if (track && created?.id != null) {
    await chrome.storage.session.set({ cardWindowId: created.id });
  }
  return created;
}

async function openJob(jobId) {
  const bag = await db.loadAll();
  const job = bag.jobs.find((item) => item.id === String(jobId));
  if (!job?.url) return { ok: false, error: "This job is no longer saved." };
  await chrome.tabs.create({ url: job.url });
  return { ok: true };
}

async function notifyAll(batch, settings, total, sentToday = 0) {
  const warnings = [];
  if (!batch.length) return "";
  const head = batch[0];
  const more = Math.max(0, total - 1);

  if (settings.cardNotification && !(await cardIsOpen())) {
    try {
      await openCard(head.id, false, { focus: false, extra: more, track: true });
    } catch (error) {
      warnings.push(error.message || "Could not open the alert card.");
    }
  }

  if (settings.desktopNotification) {
    try {
      const many = total > 1;
      await chrome.notifications.create(head.id, {
        type: "basic",
        iconUrl: chrome.runtime.getURL("icons/icon128.png"),
        title: many ? `${total} new Freelancer jobs` : head.title,
        message: many ? head.title : `${budgetLabel(head)} · ${bidsLabel(head)}`,
        priority: 2,
        buttons: [{ title: "Open job" }, { title: "Generate proposal" }]
      });
    } catch {
      warnings.push("Desktop notification failed.");
    }
  }

  if (settings.telegramEnabled && (!settings.telegramBotToken || !settings.telegramChatId)) {
    warnings.push("Telegram is on, but the bot token or chat id is missing.");
  } else if (settings.telegramEnabled) {
    for (let index = 0; index < batch.length; index += 1) {
      const job = batch[index];
      try {
        await sendTelegram({
          token: settings.telegramBotToken,
          chatId: settings.telegramChatId,
          text: jobAlertText(job, sentToday),
          url: job.url,
          jobId: job.id
        });
      } catch (error) {
        warnings.push(`Telegram: ${error.message}`);
        break;
      }
      if (index < batch.length - 1) await delay(350);
    }
    if (total > batch.length && !warnings.some((item) => item.startsWith("Telegram:"))) {
      try {
        await sendTelegram({
          token: settings.telegramBotToken,
          chatId: settings.telegramChatId,
          text: `${total - batch.length} more matching Freelancer jobs are in the extension.`
        });
      } catch (error) {
        warnings.push(`Telegram: ${error.message}`);
      }
    }
  }

  return warnings.filter(Boolean).join(" ");
}

async function pollInner({ scan = false, manual = false } = {}) {
  const bag = await db.loadAll();
  const { settings } = bag;
  let { meta } = bag;
  if (!settings.enabled && !manual && !scan) {
    return { ok: true, skipped: true, newCount: 0 };
  }
  if (!manual && !scan && meta.lastCheck) {
    const earliest = settings.pollSeconds * 1000 - 5000;
    if (Date.now() - meta.lastCheck < earliest) {
      return { ok: true, skipped: true, newCount: 0 };
    }
  }
  if (!meta.installedAt) {
    meta = await db.patchMeta({ installedAt: Date.now() });
  }

  let found;
  try {
    found = await fetchProjects(settings, { scan });
  } catch (error) {
    await db.patchMeta({
      lastCheck: Date.now(),
      lastError: error.message,
      lastRun: scan ? "scan" : "poll"
    });
    return { ok: false, error: error.message };
  }

  const seenNow = new Set(bag.seenIds.map(String));
  if (!meta.initialized && !scan) {
    for (const job of found) seenNow.add(job.id);
    await db.saveSeen([...seenNow]);
    await db.patchMeta({
      initialized: true,
      lastCheck: Date.now(),
      lastError: "",
      lastWarning: "",
      lastRun: "seed",
      lastNewCount: 0
    });
    return { ok: true, newCount: 0, run: "seed" };
  }

  const known = new Set(bag.jobs.map((job) => job.id));
  const fresh = [];
  const cutoff = (meta.installedAt || Date.now()) - HOUR;
  for (const job of found) {
    const isNew = !seenNow.has(job.id);
    seenNow.add(job.id);
    if (!jobMatches(job, settings) || known.has(job.id)) continue;
    if (scan || (isNew && job.submitted >= cutoff)) fresh.push(job);
  }
  fresh.sort((a, b) => b.submitted - a.submitted);
  const located = fresh.length ? await attachClientPlaces(fresh) : [];

  const stamped = located.map((job) => ({
    ...job,
    unread: true,
    saved: false,
    proposal: "",
    foundAt: Date.now()
  }));
  const jobs = db.trimJobs([...stamped, ...bag.jobs]);
  await db.saveJobs(jobs);
  await db.saveSeen([...seenNow]);
  const sentToday = stamped.length ? addSentToday(meta, stamped.length, bag.jobs) : meta.sentToday;

  let warning = "";
  if (stamped.length) {
    warning = await notifyAll(stamped.slice(0, 8), settings, stamped.length, sentToday.count);
  }
  await db.patchMeta({
    initialized: true,
    lastCheck: Date.now(),
    lastError: "",
    lastWarning: warning,
    lastRun: scan ? "scan" : "poll",
    lastNewCount: stamped.length,
    ...(sentToday ? { sentToday } : {})
  });
  await publishBadge(jobs);
  return { ok: true, newCount: stamped.length, run: scan ? "scan" : "poll", warning };
}

async function dispatch(message) {
  switch (message?.type) {
    case MSG.GET_STATE: {
      const bag = await db.loadAll();
      return { ok: true, ...bag };
    }
    case MSG.SAVE_SETTINGS: {
      const settings = sanitizeSettings(message.settings, { strict: true });
      await db.saveSettings(settings);
      await syncAlarm(settings);
      if (!settings.enabled) await chrome.action.setBadgeText({ text: "" });
      else await publishBadge((await db.loadAll()).jobs);
      if (settings.telegramEnabled && settings.telegramBotToken) startTelegramLoop();
      else updatesAbort?.abort();
      return { ok: true };
    }
    case MSG.SET_ENABLED: {
      const bag = await db.loadAll();
      const settings = sanitizeSettings({ ...bag.settings, enabled: !!message.enabled });
      await db.saveSettings(settings);
      await syncAlarm(settings);
      if (!settings.enabled) await chrome.action.setBadgeText({ text: "" });
      else await publishBadge(bag.jobs);
      return { ok: true, enabled: settings.enabled };
    }
    case MSG.POLL:
      return pollInner({ manual: true });
    case MSG.SCAN:
      return pollInner({ scan: true, manual: true });
    case MSG.GET_JOB: {
      const bag = await db.loadAll();
      const job = bag.jobs.find((item) => item.id === String(message.jobId));
      if (!job) return { ok: false, error: "This job is no longer saved." };
      return {
        ok: true,
        job,
        openaiReady: !!bag.settings.openaiApiKey,
        telegramReady: !!(bag.settings.telegramBotToken && bag.settings.telegramChatId),
        sentToday: sentTodayCount(bag.meta, bag.jobs)
      };
    }
    case MSG.OPEN_CARD:
      await openCard(String(message.jobId), !!message.generate, { focus: true });
      return { ok: true };
    case MSG.GENERATE: {
      const bag = await db.loadAll();
      const job = bag.jobs.find((item) => item.id === String(message.jobId));
      if (!job) return { ok: false, error: "This job is no longer saved." };
      const text = await generateProposal({
        apiKey: bag.settings.openaiApiKey,
        model: bag.settings.openaiModel,
        job,
        profile: profileFromSettings(bag.settings)
      });
      await db.updateJob(job.id, { proposal: text });
      return { ok: true, text };
    }
    case MSG.SAVE_PROPOSAL: {
      const text = String(message.text || "").slice(0, 8000);
      const job = await db.updateJob(message.jobId, { proposal: text });
      if (!job) return { ok: false, error: "This job is no longer saved." };
      return { ok: true };
    }
    case MSG.SEND_PROPOSAL: {
      const text = String(message.text || "").trim();
      if (!text) return { ok: false, error: "Write a proposal first." };
      const bag = await db.loadAll();
      const job = bag.jobs.find((item) => item.id === String(message.jobId));
      if (!job) return { ok: false, error: "This job is no longer saved." };
      await sendTelegram({
        token: bag.settings.telegramBotToken,
        chatId: bag.settings.telegramChatId,
        text: proposalMessage(job, text),
        url: job.url
      });
      await db.updateJob(job.id, { proposal: text });
      return { ok: true };
    }
    case MSG.TOGGLE_SAVED: {
      const bag = await db.loadAll();
      const current = bag.jobs.find((item) => item.id === String(message.jobId));
      if (!current) return { ok: false, error: "This job is no longer saved." };
      const saved = !current.saved;
      await db.updateJob(current.id, { saved });
      return { ok: true, saved };
    }
    case MSG.MARK_READ: {
      await db.updateJob(message.jobId, { unread: false });
      await publishBadge((await db.loadAll()).jobs);
      return { ok: true };
    }
    case MSG.MARK_ALL_READ: {
      const bag = await db.loadAll();
      await db.saveJobs(bag.jobs.map((job) => ({ ...job, unread: false })));
      await publishBadge([]);
      return { ok: true };
    }
    case MSG.CLEAR_JOBS: {
      await db.saveJobs([]);
      await publishBadge([]);
      return { ok: true };
    }
    case MSG.RESET_SEEN: {
      await db.saveSeen([]);
      await db.patchMeta({ initialized: false, lastRun: "", lastNewCount: 0 });
      return { ok: true };
    }
    case MSG.FIND_CHAT: {
      const resume = pauseTelegramUpdates();
      try {
        try {
          const chat = await findTelegramChat(message.token);
          return { ok: true, ...chat };
        } catch (error) {
          const bag = await db.loadAll();
          if (bag.meta.telegramChatId && /no chat found/i.test(error.message || "")) {
            return {
              ok: true,
              id: bag.meta.telegramChatId,
              name: bag.meta.telegramChatName || "Telegram chat",
              others: []
            };
          }
          throw error;
        }
      } finally {
        resume();
        startTelegramLoop();
      }
    }
    case MSG.TEST_TELEGRAM: {
      const bag = await db.loadAll();
      await sendTelegram({
        token: bag.settings.telegramBotToken,
        chatId: bag.settings.telegramChatId,
        text: TELEGRAM_TEST_TEXT
      });
      return { ok: true };
    }
    case MSG.TEST_OPENAI: {
      const bag = await db.loadAll();
      const text = await pingOpenAI({
        apiKey: bag.settings.openaiApiKey,
        model: bag.settings.openaiModel
      });
      return { ok: true, text };
    }
    default:
      return { ok: false, error: "Unknown message." };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "refresh-tick") {
    enqueue(() => pollInner())
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error.message || "Something went wrong." }));
    return true;
  }
  enqueue(() => dispatch(message)).then(sendResponse, (error) => {
    sendResponse({ ok: false, error: error.message || "Something went wrong." });
  });
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "poll") return;
  enqueue(() => pollInner()).catch((error) => console.error(error));
});

chrome.windows.onRemoved.addListener((windowId) => {
  enqueue(async () => {
    const stored = await chrome.storage.session.get("cardWindowId");
    if (stored.cardWindowId === windowId) await chrome.storage.session.remove("cardWindowId");
  }).catch(() => {});
});

chrome.notifications.onClicked.addListener((id) => {
  enqueue(() => openCard(id, false, { focus: true })).catch((error) => console.error(error));
});

chrome.notifications.onButtonClicked.addListener((id, index) => {
  enqueue(() => (index === 0 ? openJob(id) : openCard(id, true, { focus: true }))).catch((error) =>
    console.error(error)
  );
});

async function boot() {
  const bag = await db.loadAll();
  if (!bag.meta.installedAt) await db.patchMeta({ installedAt: Date.now() });
  await syncAlarm(bag.settings);
  await publishBadge(bag.jobs);
  if (bag.settings.telegramEnabled && bag.settings.telegramBotToken) startTelegramLoop();
}

let telegramLoop = null;
let updatesAbort = null;
let pauseGate = null;
let releasePause = null;

function pauseTelegramUpdates() {
  if (!pauseGate) {
    pauseGate = new Promise((resolve) => {
      releasePause = resolve;
    });
  }
  updatesAbort?.abort();
  return () => {
    const release = releasePause;
    pauseGate = null;
    releasePause = null;
    release?.();
  };
}

function startTelegramLoop() {
  if (telegramLoop) return;
  telegramLoop = runTelegramLoop().finally(() => {
    telegramLoop = null;
  });
}

async function rememberTelegramChat(update) {
  const chat = update?.message?.chat || update?.edited_message?.chat;
  if (!chat || chat.id == null) return;
  const name = [chat.first_name, chat.last_name].filter(Boolean).join(" ")
    || chat.title
    || (chat.username ? `@${chat.username}` : "Telegram chat");
  await db.patchMeta({
    telegramChatId: String(chat.id),
    telegramChatName: name
  });
}

async function handleTelegramUpdate(update) {
  const query = update?.callback_query;
  if (!query?.data || !String(query.data).startsWith("proposal:")) return;
  const bag = await db.loadAll();
  const token = bag.settings.telegramBotToken;
  const chatId = query.message?.chat?.id;
  if (!token || chatId == null) return;
  const job = bag.jobs.find((item) => item.id === String(query.data).slice("proposal:".length));
  if (!job) {
    await answerCallbackQuery({
      token,
      callbackId: query.id,
      text: "This job is no longer saved.",
      showAlert: true
    });
    return;
  }
  if (!bag.settings.openaiApiKey) {
    await answerCallbackQuery({
      token,
      callbackId: query.id,
      text: "Add an OpenAI API key in the extension settings.",
      showAlert: true
    });
    return;
  }
  await answerCallbackQuery({ token, callbackId: query.id, text: "Writing the proposal…" });
  try {
    const text = await generateProposal({
      apiKey: bag.settings.openaiApiKey,
      model: bag.settings.openaiModel,
      job,
      profile: profileFromSettings(bag.settings)
    });
    await db.updateJob(job.id, { proposal: text });
    await sendTelegram({ token, chatId, text: proposalMessage(job, text), url: job.url });
  } catch (error) {
    await sendTelegram({
      token,
      chatId,
      text: `Could not write the proposal. ${String(error.message || "Try again from the extension.").replace(/[<>&]/g, "")}`
    });
  }
}

async function runTelegramLoop() {
  while (true) {
    if (pauseGate) await pauseGate;
    const bag = await db.loadAll();
    if (!bag.settings.telegramEnabled || !bag.settings.telegramBotToken) return;
    let updates = [];
    try {
      updatesAbort = new AbortController();
      updates = await getTelegramUpdates({
        token: bag.settings.telegramBotToken,
        offset: bag.meta.telegramOffset || 0,
        timeout: 25,
        signal: updatesAbort.signal
      });
    } catch (error) {
      if (error?.name === "AbortError") continue;
      await delay(4000);
      continue;
    } finally {
      updatesAbort = null;
    }
    let offset = bag.meta.telegramOffset || 0;
    for (const update of updates) {
      offset = update.update_id + 1;
      try {
        await enqueue(async () => {
          await rememberTelegramChat(update);
          await handleTelegramUpdate(update);
        });
      } catch (error) {
        console.error(error);
      }
    }
    if (updates.length) await db.patchMeta({ telegramOffset: offset });
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  enqueue(async () => {
    await boot();
    if (details.reason === "install") await chrome.runtime.openOptionsPage();
  }).catch((error) => console.error(error));
});

chrome.runtime.onStartup.addListener(() => {
  enqueue(() => boot()).catch((error) => console.error(error));
});

enqueue(() => boot()).catch((error) => console.error(error));
