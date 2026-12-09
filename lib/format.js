const LANGUAGES = {
  en: "English",
  pt: "Portuguese",
  es: "Spanish",
  de: "German",
  fr: "French",
  it: "Italian",
  nl: "Dutch",
  pl: "Polish",
  ru: "Russian",
  uk: "Ukrainian",
  ar: "Arabic",
  hi: "Hindi",
  zh: "Chinese",
  ja: "Japanese",
  ko: "Korean",
  tr: "Turkish",
  id: "Indonesian",
  vi: "Vietnamese",
  th: "Thai",
  sv: "Swedish",
  da: "Danish",
  fi: "Finnish",
  no: "Norwegian",
  cs: "Czech",
  ro: "Romanian",
  el: "Greek",
  he: "Hebrew",
  bn: "Bengali",
  ur: "Urdu",
  ms: "Malay",
  tl: "Filipino"
};

export function languageName(code) {
  if (!code) return "";
  const key = String(code).toLowerCase().split(/[-_]/)[0];
  return LANGUAGES[key] || String(code).toUpperCase();
}

export function fmtAmount(value) {
  if (value == null || value === "" || Number.isNaN(Number(value))) return "";
  const num = Number(value);
  if (!Number.isFinite(num)) return "";
  if (Number.isInteger(num)) return num.toLocaleString("en-US");
  return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function budgetLabel(job) {
  const min = fmtAmount(job.budgetMin);
  const max = fmtAmount(job.budgetMax);
  const code = job.currency || "USD";
  let amount = "Budget open";
  if (min && max && min !== max) amount = `${code} ${min} – ${max}`;
  else if (min || max) amount = `${code} ${min || max}`;
  if (job.type === "hourly" && amount !== "Budget open") amount += "/hr";
  else if (job.type === "hourly") amount = "Hourly";
  return amount;
}

export function bidsLabel(job) {
  const count = Number(job.bids) || 0;
  const noun = count === 1 ? "bid" : "bids";
  if (count > 0 && job.bidAvg) {
    return `${count} ${noun} · avg ${job.currency || "USD"} ${fmtAmount(job.bidAvg)}`;
  }
  return `${count} ${noun}`;
}

export function placeLabel(job) {
  if (job.country) return job.country;
  return languageName(job.language);
}

export function relativeTime(ms) {
  const stamp = Number(ms);
  if (!Number.isFinite(stamp) || stamp <= 0) return "Just now";
  const seconds = Math.max(0, (Date.now() - stamp) / 1000);
  if (seconds < 45) return "Just now";
  if (seconds < 3600) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return `${minutes} min ago`;
  }
  if (seconds < 86400) {
    const hours = Math.max(1, Math.round(seconds / 3600));
    return `${hours} h ago`;
  }
  const days = Math.max(1, Math.round(seconds / 86400));
  return `${days} d ago`;
}

export function clockTime(ms) {
  const stamp = Number(ms);
  const date = Number.isFinite(stamp) && stamp > 0 ? new Date(stamp) : new Date();
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function clockStamp(ms) {
  const stamp = Number(ms);
  if (!Number.isFinite(stamp) || stamp <= 0) return "Not checked yet";
  return new Date(stamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
