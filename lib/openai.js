import { budgetLabel, bidsLabel, languageName, placeLabel } from "./format.js";
import { timeoutSignal, readJson, isTimeout } from "./http.js";
import { cleanText, truncate } from "./text.js";

const TONE = {
  professional: "Tone: professional, calm, and specific.",
  friendly: "Tone: friendly and approachable, still concrete.",
  direct: "Tone: direct and concise. Prefer short sentences."
};

function languageInstruction(profile, job) {
  if (!profile.proposalLanguage || profile.proposalLanguage === "auto") {
    const name = languageName(job.language);
    return name
      ? `Write the proposal in ${name}, matching the job post.`
      : "Write the proposal in the same language as the job post.";
  }
  return `Write the proposal in ${profile.proposalLanguage}.`;
}

function field(label, value) {
  const text = cleanText(value);
  return `${label}: ${text || "(not provided)"}`;
}

function systemPrompt(profile, job) {
  return [
    "You write bid proposals for Freelancer.com.",
    languageInstruction(profile, job),
    TONE[profile.tone] || TONE.professional,
    "Use only facts from the freelancer profile. Never invent years of experience, clients, metrics, employers, or past projects.",
    "If the profile is thin, be specific about the posted job instead of fabricating proof.",
    "Do not claim you opened attachments or files you were not given.",
    "Plain text only. No markdown, no subject line, no bullet symbols other than simple hyphens.",
    "Start with the proposal itself. No preamble such as 'Here is a proposal'.",
    "Structure: one opener that refers to the actual job, a short fit paragraph, three concrete steps, rate or timing only if the profile includes them, then one useful question.",
    "Stay under 170 words.",
    "End with the freelancer's name only when a name is provided. Never leave placeholders like [Your Name]."
  ].join("\n");
}

function userPrompt(job, profile) {
  return [
    "Freelancer profile",
    field("Name", profile.name),
    field("Title", profile.title),
    field("Skills", profile.skills),
    field("Experience", profile.experience),
    field("Rate and availability", profile.rate),
    field("Links", profile.links),
    "",
    "Job",
    field("Title", job.title),
    field("Type", job.type),
    field("Budget", budgetLabel(job)),
    field("Skills", job.skills.join(", ")),
    field("Bids", bidsLabel(job)),
    field("Location or language", placeLabel(job)),
    "Description:",
    truncate(cleanText(job.description), 6000) || "(no description)"
  ].join("\n");
}

function messageText(choice) {
  const content = choice?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text || part?.content || ""))
      .join("")
      .trim();
  }
  return "";
}

async function complete(apiKey, body) {
  let response;
  try {
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: timeoutSignal(45000)
    });
  } catch (error) {
    if (isTimeout(error)) throw new Error("OpenAI took too long to answer.");
    throw new Error("Could not reach OpenAI. Check your connection.");
  }

  const data = await readJson(response);
  if (!response.ok) {
    throw new Error(data.error?.message || `OpenAI returned HTTP ${response.status}.`);
  }
  const text = messageText(data.choices?.[0]);
  if (!text) throw new Error("OpenAI returned an empty proposal.");
  return text;
}

async function chat({ apiKey, model, messages, maxTokens }) {
  const body = {
    model: model || "gpt-4o-mini",
    temperature: 0.6,
    max_tokens: maxTokens,
    messages
  };
  try {
    return await complete(apiKey, body);
  } catch (error) {
    const reason = String(error.message || "").toLowerCase();
    let changed = false;
    if (reason.includes("max_tokens") || reason.includes("max_completion_tokens")) {
      delete body.max_tokens;
      body.max_completion_tokens = maxTokens;
      changed = true;
    }
    if (reason.includes("temperature")) {
      delete body.temperature;
      changed = true;
    }
    if (!changed) throw error;
    return complete(apiKey, body);
  }
}

export async function generateProposal({ apiKey, model, job, profile }) {
  if (!apiKey) throw new Error("Add an OpenAI API key in Settings.");
  return chat({
    apiKey,
    model,
    maxTokens: 700,
    messages: [
      { role: "system", content: systemPrompt(profile, job) },
      { role: "user", content: userPrompt(job, profile) }
    ]
  });
}

export async function pingOpenAI({ apiKey, model }) {
  if (!apiKey) throw new Error("Add an OpenAI API key first.");
  return chat({
    apiKey,
    model,
    maxTokens: 16,
    messages: [{ role: "user", content: "Reply with the single word: ok" }]
  });
}
