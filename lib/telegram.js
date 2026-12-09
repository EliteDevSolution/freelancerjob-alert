import { bidsLabel, budgetLabel, placeLabel } from "./format.js";
import { timeoutSignal, readJson, isTimeout } from "./http.js";
import { cleanText, escapeHtml, truncate } from "./text.js";

function markup(url) {
  if (!url) return undefined;
  return {
    inline_keyboard: [[{ text: "Open on Freelancer", url }]]
  };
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

export async function sendTelegram({ token, chatId, text, url }) {
  if (!token || !chatId) throw new Error("Add a Telegram bot token and chat id in Settings.");
  const payload = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: markup(url)
  };
  try {
    return await postTelegram(token, payload);
  } catch (error) {
    if (!/parse|entity|can't parse/i.test(error.message || "")) throw error;
    return postTelegram(token, {
      chat_id: chatId,
      text: String(text).replace(/<[^>]+>/g, ""),
      disable_web_page_preview: true,
      reply_markup: markup(url)
    });
  }
}

export function jobAlertText(job) {
  const meta = [budgetLabel(job), placeLabel(job), bidsLabel(job)].filter(Boolean).join(" · ");
  const skills = job.skills.join(", ");
  const description = truncate(cleanText(job.description), 900);
  const lines = [
    "<b>New Freelancer job</b>",
    `<b>${escapeHtml(job.title)}</b>`,
    escapeHtml(meta)
  ];
  if (skills) lines.push(escapeHtml(skills));
  if (description) lines.push("", escapeHtml(description));
  lines.push("", `<a href="${escapeHtml(job.url)}">Open on Freelancer</a>`);
  return lines.join("\n");
}

export function proposalMessage(job, proposal) {
  const header = [
    "<b>Proposal draft</b>",
    `<b>${escapeHtml(job.title)}</b>`,
    `<a href="${escapeHtml(job.url)}">Open on Freelancer</a>`,
    ""
  ].join("\n");
  const room = Math.max(240, 3900 - header.length);
  return `${header}${escapeHtml(truncate(cleanText(proposal), room))}`;
}

export const TELEGRAM_TEST_TEXT =
  "Freelancer Job Alert is connected. New matching jobs will show up in this chat.";
