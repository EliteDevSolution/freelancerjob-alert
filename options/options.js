import { MSG } from "../lib/messages.js";
import { DEFAULT_SETTINGS } from "../lib/settings.js";

const form = document.querySelector("#settingsForm");
const formError = document.querySelector("#formError");
const toast = document.querySelector("#toast");
const saveBtn = document.querySelector("#save");

const fields = [
  "enabled",
  "pollSeconds",
  "keywords",
  "excludeKeywords",
  "skills",
  "languages",
  "projectType",
  "minBudget",
  "maxBudget",
  "maxBids",
  "profileName",
  "profileTitle",
  "profileSkills",
  "profileExperience",
  "profileRate",
  "profileLinks",
  "proposalLanguage",
  "tone",
  "openaiApiKey",
  "openaiModel",
  "telegramEnabled",
  "telegramBotToken",
  "telegramChatId",
  "cardNotification",
  "desktopNotification",
  "freelancerToken"
];

function inExtension() {
  return typeof chrome !== "undefined" && !!chrome.runtime?.id;
}

function element(id) {
  return document.getElementById(id);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function setResult(id, message, ok) {
  const node = element(id);
  node.textContent = message || "";
  node.classList.toggle("ok", !!ok);
  node.classList.toggle("error", !!message && !ok);
}

function readForm() {
  const settings = {};
  for (const id of fields) {
    const node = element(id);
    if (node.type === "checkbox") settings[id] = node.checked;
    else settings[id] = node.value;
  }
  if (settings.minBudget === "") settings.minBudget = null;
  if (settings.maxBudget === "") settings.maxBudget = null;
  if (settings.maxBids === "") settings.maxBids = null;
  return settings;
}

function fillForm(settings) {
  const values = { ...DEFAULT_SETTINGS, ...settings };
  for (const id of fields) {
    const node = element(id);
    const value = values[id];
    if (node.type === "checkbox") node.checked = !!value;
    else node.value = value == null ? "" : value;
  }
}

async function persist() {
  formError.hidden = true;
  formError.textContent = "";
  if (!inExtension()) {
    showToast("Save runs after the extension is loaded in Chrome.");
    return false;
  }
  const response = await chrome.runtime.sendMessage({
    type: MSG.SAVE_SETTINGS,
    settings: readForm()
  });
  if (!response?.ok) {
    formError.hidden = false;
    formError.textContent = response?.error || "Could not save.";
    return false;
  }
  return true;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveBtn.disabled = true;
  try {
    if (await persist()) showToast("Saved");
  } finally {
    saveBtn.disabled = false;
  }
});

document.querySelectorAll(".reveal").forEach((button) => {
  button.addEventListener("click", () => {
    const input = element(button.dataset.target);
    const showing = input.type === "text";
    input.type = showing ? "password" : "text";
    button.textContent = showing ? "Show" : "Hide";
  });
});

element("testOpenai").addEventListener("click", async () => {
  setResult("openaiResult", "Sending a test prompt…", false);
  if (!(await persist())) {
    setResult("openaiResult", formError.textContent, false);
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: MSG.TEST_OPENAI });
  if (!response?.ok) {
    setResult("openaiResult", response?.error || "OpenAI did not answer.", false);
    return;
  }
  setResult("openaiResult", `OpenAI replied: ${response.text}`, true);
});

element("findChat").addEventListener("click", async () => {
  const button = element("findChat");
  button.disabled = true;
  setResult("telegramResult", "Looking for your chat…", false);
  try {
    if (!inExtension()) {
      setResult("telegramResult", "Get chat id runs after the extension is loaded in Chrome.", false);
      return;
    }
    const response = await chrome.runtime.sendMessage({
      type: MSG.FIND_CHAT,
      token: element("telegramBotToken").value.trim()
    });
    if (!response?.ok) {
      setResult("telegramResult", response?.error || "Could not find a chat id.", false);
      return;
    }
    element("telegramChatId").value = response.id;
    const saved = await persist();
    const extra = response.others?.length
      ? ` Other chats: ${response.others.map((chat) => `${chat.name} (${chat.id})`).join(", ")}.`
      : "";
    setResult(
      "telegramResult",
      saved
        ? `Chat id ${response.id} saved for ${response.name}.${extra}`
        : `Chat id ${response.id} filled for ${response.name}.${extra}`,
      !!saved
    );
  } catch (error) {
    setResult("telegramResult", error.message || "Could not find a chat id.", false);
  } finally {
    button.disabled = false;
  }
});

element("testTelegram").addEventListener("click", async () => {
  setResult("telegramResult", "Sending…", false);
  if (!(await persist())) {
    setResult("telegramResult", formError.textContent, false);
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: MSG.TEST_TELEGRAM });
  if (!response?.ok) {
    setResult("telegramResult", response?.error || "Telegram did not accept the message.", false);
    return;
  }
  element("telegramEnabled").checked = true;
  await persist();
  setResult("telegramResult", "Test message sent. Telegram alerts are on.", true);
});

element("preview").addEventListener("click", () => {
  const url = "../notification/notification.html?demo=1";
  if (inExtension()) {
    chrome.windows.create({
      url: chrome.runtime.getURL("notification/notification.html?demo=1"),
      type: "popup",
      width: 440,
      height: 740
    });
  } else {
    window.open(url, "_blank", "noopener");
  }
});

element("clearJobs").addEventListener("click", async () => {
  if (!inExtension()) return;
  if (!confirm("Clear all saved jobs and proposal drafts on this computer?")) return;
  const response = await chrome.runtime.sendMessage({ type: MSG.CLEAR_JOBS });
  showToast(response?.ok ? "Saved jobs cleared" : response?.error || "Could not clear jobs");
});

element("resetSeen").addEventListener("click", async () => {
  if (!inExtension()) return;
  if (!confirm("The next check will mark current projects as seen and will not alert for them.")) return;
  const response = await chrome.runtime.sendMessage({ type: MSG.RESET_SEEN });
  showToast(response?.ok ? "The next check will re-seed seen projects" : response?.error || "Could not reset");
});

if (inExtension()) {
  chrome.runtime.sendMessage({ type: MSG.GET_STATE }).then((state) => {
    if (state?.ok) fillForm(state.settings);
  });
} else {
  fillForm(DEFAULT_SETTINGS);
}
