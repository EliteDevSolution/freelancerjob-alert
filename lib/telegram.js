import { budgetLabel, clockTime, fmtAmount, placeLabel, relativeTime } from "./format.js";
import { timeoutSignal, readJson, isTimeout } from "./http.js";
import { cleanText, escapeHtml, truncate } from "./text.js";

function markup({ url, jobId } = {}) {
  const rows = [];
  if (url) rows.push([{ text: "🔗 Open on Freelancer", url }]);
  if (jobId) rows.push([{ text: "✏️ Generate proposal", callback_data: `proposal:${jobId}` }]);
  return rows.length ? { inline_keyboard: rows } : undefined;
}

function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return `${parts[0][0].toUpperCase()}.`;
  return `${parts[0][0].toUpperCase()}. ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function bidCount(job) {
  const count = Number(job.bids) || 0;
  return `${count} bid${count === 1 ? "" : "s"}`;
}

function avgBidLabel(job) {
  const code = job.currency || "USD";
  if (Number(job.bids) > 0 && Number(job.bidAvg) > 0) {
    return `Avg bid: ${code} ${fmtAmount(job.bidAvg)}`;
  }
  return "Avg bid: —";
}

function ratingLine(job) {
  const bids = `👥 ${bidCount(job)} · ${avgBidLabel(job)}`;
  const who = initials(job.clientName);
  const score = job.rating == null ? "" : `${Number(job.rating).toFixed(2)} of 5.00`;
  if (!who && !score) return bids;
  const star = [who, score ? `(${score})` : ""].filter(Boolean).join(" ");
  return `⭐ ${star} · ${bids}`;
}

function chatFromUpdate(update) {
  return (
    update?.message?.chat ||
    update?.edited_message?.chat ||
    update?.channel_post?.chat ||
    update?.my_chat_member?.chat ||
    update?.chat_member?.chat ||
    update?.callback_query?.message?.chat ||
    null
  );
}

function chatLabel(chat) {
  const person = [chat.first_name, chat.last_name].filter(Boolean).join(" ");
  return person || chat.title || (chat.username ? `@${chat.username}` : "Telegram chat");
}

async function telegramRequest(token, method) {
  let response;
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      signal: timeoutSignal(20000)
    });
  } catch (error) {
    if (isTimeout(error)) throw new Error("Telegram took too long to answer.");
    throw new Error("Could not reach Telegram. Check your connection.");
  }
  const data = await readJson(response);
  if (!response.ok || data.ok === false) {
    const description = data.description || `Telegram returned HTTP ${response.status}.`;
    if (/unauthorized/i.test(description)) {
      throw new Error("That bot token was rejected. Copy the full token from BotFather.");
    }
    throw new Error(description);
  }
  return data;
}

export async function findTelegramChat(token) {
  const trimmed = String(token || "").trim();
  if (!trimmed) throw new Error("Paste the bot token first.");
  const data = await telegramRequest(trimmed, "getUpdates");
  const updates = Array.isArray(data.result) ? data.result : [];
  const chats = [];
  const seen = new Set();
  for (let index = updates.length - 1; index >= 0; index -= 1) {
    const chat = chatFromUpdate(updates[index]);
    if (!chat || chat.id == null) continue;
    const id = String(chat.id);
    if (seen.has(id)) continue;
    seen.add(id);
    chats.push({ id, name: chatLabel(chat), type: chat.type || "" });
  }
  if (!chats.length) {
    throw new Error("No chat found yet. Open your bot in Telegram, send it any message, then click Get chat id again.");
  }
  const [latest, ...others] = chats;
  return { ...latest, others: others.slice(0, 4) };
}

async function postTelegram(token, payload) {
  let response;
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: timeoutSignal(20000)
    });
  } catch (error) {
    if (isTimeout(error)) throw new Error("Telegram took too long to answer.");
    throw new Error("Could not reach Telegram. Check your connection.");
  }

  const data = await readJson(response);
  if (!response.ok || data.ok === false) {
    throw new Error(data.description || `Telegram returned HTTP ${response.status}.`);
  }
  return data;
}

export async function sendTelegram({ token, chatId, text, url, jobId }) {
  if (!token || !chatId) throw new Error("Add a Telegram bot token and chat id in Settings.");
  const replyMarkup = markup({ url, jobId });
  const payload = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: replyMarkup
  };
  try {
    return await postTelegram(token, payload);
  } catch (error) {
    if (!/parse|entity|can't parse/i.test(error.message || "")) throw error;
    return postTelegram(token, {
      chat_id: chatId,
      text: String(text).replace(/<[^>]+>/g, ""),
      disable_web_page_preview: true,
      reply_markup: replyMarkup
    });
  }
}

export async function getTelegramUpdates({ token, offset = 0, timeout = 0, signal }) {
  const url = new URL(`https://api.telegram.org/bot${token}/getUpdates`);
  url.searchParams.set("timeout", String(timeout));
  if (offset) url.searchParams.set("offset", String(offset));
  url.searchParams.set("allowed_updates", JSON.stringify(["message", "callback_query"]));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), (Number(timeout) + 15) * 1000);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const data = await readJson(response);
    if (!response.ok || data.ok === false) {
      throw new Error(data.description || `Telegram returned HTTP ${response.status}.`);
    }
    return Array.isArray(data.result) ? data.result : [];
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError") {
      const aborted = new Error("aborted");
      aborted.name = "AbortError";
      throw aborted;
    }
    if (isTimeout(error)) throw new Error("Telegram took too long to answer.");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function answerCallbackQuery({ token, callbackId, text = "", showAlert = false }) {
  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: callbackId,
        text: text || undefined,
        show_alert: showAlert
      }),
      signal: timeoutSignal(15000)
    });
  } catch {
    // The proposal can still be sent if Telegram already dismissed the tap.
  }
}

export function jobAlertText(job, sentToday = 0) {
  const meta = [
    `🕐 ${relativeTime(job.submitted)}`,
    placeLabel(job) ? `🌐 ${placeLabel(job)}` : ""
  ].filter(Boolean).join(" · ");
  const description = truncate(cleanText(job.description), 700);
  const lines = [
    "🎯 <b>New Freelancer job</b>",
    "",
    `<b>${escapeHtml(job.title)}</b>`,
    "",
    escapeHtml(meta),
    escapeHtml(`💰 Budget: ${budgetLabel(job)}`),
    escapeHtml(ratingLine(job))
  ];
  if (job.skills?.length) lines.push(`🔧 ${escapeHtml(job.skills.join(", "))}`);
  if (description) lines.push("", escapeHtml(description));
  lines.push(escapeHtml(`📨 Sent today: ${Number(sentToday) || 0}`));
  lines.push("", escapeHtml(clockTime(job.foundAt || job.submitted)));
  return lines.join("\n");
}

export function proposalMessage(job, proposal) {
  const header = [
    "✏️ <b>Proposal draft</b>",
    "",
    `<b>${escapeHtml(job.title)}</b>`,
    ""
  ].join("\n");
  const room = Math.max(240, 3900 - header.length);
  return `${header}${escapeHtml(truncate(cleanText(proposal), room))}`;
}

export const TELEGRAM_TEST_TEXT =
  "Freelancer Job Alert is connected. New matching jobs will show up in this chat.";
