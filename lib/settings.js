const PROPOSAL_LANGUAGES = new Set([
  "auto",
  "English",
  "Portuguese",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Arabic",
  "Hindi",
  "Indonesian"
]);

const TONES = new Set(["professional", "friendly", "direct"]);
const PROJECT_TYPES = new Set(["any", "fixed", "hourly"]);

export const POLL_CHOICES = [
  { seconds: 30, label: "30 seconds" },
  { seconds: 45, label: "45 seconds" },
  { seconds: 60, label: "1 minute" },
  { seconds: 90, label: "1 minute 30 seconds" },
  { seconds: 120, label: "2 minutes" },
  { seconds: 180, label: "3 minutes" },
  { seconds: 300, label: "5 minutes" },
  { seconds: 600, label: "10 minutes" }
];

const POLL_SECONDS = new Set(POLL_CHOICES.map((choice) => choice.seconds));

export function intervalLabel(seconds) {
  const match = POLL_CHOICES.find((choice) => choice.seconds === Number(seconds));
  return match ? match.label : "2 minutes";
}

export const DEFAULT_SETTINGS = {
  enabled: true,
  pollSeconds: 120,
  pollMinutes: 2,
  keywords: "",
  excludeKeywords: "",
  skills: "",
  languages: "",
  projectType: "any",
  minBudget: null,
  maxBudget: null,
  maxBids: null,
  desktopNotification: true,
  cardNotification: true,
  telegramEnabled: false,
  telegramBotToken: "",
  telegramChatId: "",
  openaiApiKey: "",
  openaiModel: "gpt-4o-mini",
  proposalLanguage: "auto",
  tone: "professional",
  profileName: "",
  profileTitle: "",
  profileSkills: "",
  profileExperience: "",
  profileRate: "",
  profileLinks: "",
  freelancerToken: ""
};

function clip(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

function numOrNull(value) {
  if (value === "" || value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return number;
}

function validate(settings) {
  if (
    settings.minBudget != null &&
    settings.maxBudget != null &&
    settings.minBudget > settings.maxBudget
  ) {
    throw new Error("Minimum budget cannot be higher than maximum budget.");
  }
  if (
    settings.telegramBotToken &&
    !/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(settings.telegramBotToken)
  ) {
    throw new Error("That Telegram bot token does not look right. Copy the full token from BotFather.");
  }
  if (
    settings.telegramChatId &&
    !/^-?\d+$/.test(settings.telegramChatId) &&
    !/^@[A-Za-z0-9_]{4,}$/.test(settings.telegramChatId)
  ) {
    throw new Error("Telegram chat id should be a number like 123456789 or a channel @name.");
  }
  if (settings.openaiApiKey && settings.openaiApiKey.length < 20) {
    throw new Error("The OpenAI API key looks too short.");
  }
}

export function sanitizeSettings(input, { strict = false } = {}) {
  const source = input || {};
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (source[key] !== undefined) settings[key] = source[key];
  }

  settings.enabled = !!settings.enabled;
  settings.desktopNotification = !!settings.desktopNotification;
  settings.cardNotification = !!settings.cardNotification;
  settings.telegramEnabled = !!settings.telegramEnabled;

  const requested = Number(settings.pollSeconds);
  const fromMinutes = Number(settings.pollMinutes) * 60;
  const pollSeconds = POLL_SECONDS.has(requested)
    ? requested
    : POLL_SECONDS.has(fromMinutes)
      ? fromMinutes
      : DEFAULT_SETTINGS.pollSeconds;
  settings.pollSeconds = pollSeconds;
  settings.pollMinutes = pollSeconds / 60;

  settings.keywords = clip(settings.keywords, 400);
  settings.excludeKeywords = clip(settings.excludeKeywords, 400);
  settings.skills = clip(settings.skills, 400);
  settings.languages = clip(settings.languages, 80);
  settings.projectType = PROJECT_TYPES.has(settings.projectType) ? settings.projectType : "any";
  settings.minBudget = numOrNull(settings.minBudget) || null;
  settings.maxBudget = numOrNull(settings.maxBudget) || null;
  settings.maxBids = numOrNull(settings.maxBids);
  if (settings.maxBids != null) settings.maxBids = Math.round(settings.maxBids);

  settings.telegramBotToken = clip(settings.telegramBotToken, 180);
  settings.telegramChatId = clip(settings.telegramChatId, 80);
  settings.openaiApiKey = clip(settings.openaiApiKey, 300);
  settings.openaiModel = clip(settings.openaiModel, 80) || DEFAULT_SETTINGS.openaiModel;
  settings.proposalLanguage = PROPOSAL_LANGUAGES.has(settings.proposalLanguage)
    ? settings.proposalLanguage
    : "auto";
  settings.tone = TONES.has(settings.tone) ? settings.tone : "professional";
  settings.profileName = clip(settings.profileName, 80);
  settings.profileTitle = clip(settings.profileTitle, 120);
  settings.profileSkills = clip(settings.profileSkills, 400);
  settings.profileExperience = clip(settings.profileExperience, 4000);
  settings.profileRate = clip(settings.profileRate, 200);
  settings.profileLinks = clip(settings.profileLinks, 800);
  settings.freelancerToken = clip(settings.freelancerToken, 500);

  if (strict) validate(settings);
  return settings;
}

export function profileFromSettings(settings) {
  return {
    name: settings.profileName,
    title: settings.profileTitle,
    skills: settings.profileSkills,
    experience: settings.profileExperience,
    rate: settings.profileRate,
    links: settings.profileLinks,
    proposalLanguage: settings.proposalLanguage,
    tone: settings.tone
  };
}
