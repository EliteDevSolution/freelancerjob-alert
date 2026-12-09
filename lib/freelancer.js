import { timeoutSignal, readJson, isTimeout } from "./http.js";
import { fold, splitList } from "./text.js";

const ACTIVE_URL = "https://www.freelancer.com/api/projects/0.1/projects/active/";

function projectUrl(project) {
  if (project.seo_url) {
    const path = String(project.seo_url)
      .split("/")
      .map((part) => encodeURIComponent(part))
      .join("/");
    return `https://www.freelancer.com/projects/${path}`;
  }
  return `https://www.freelancer.com/projects/${encodeURIComponent(project.id)}`;
}

function countryFromUser(user) {
  return user?.country?.name || user?.location?.country?.name || null;
}

function attachUsers(projects, users) {
  const map = new Map();
  if (Array.isArray(users)) {
    for (const user of users) {
      if (user?.id != null) map.set(String(user.id), user);
    }
  } else if (users && typeof users === "object") {
    for (const [key, user] of Object.entries(users)) {
      if (user && typeof user === "object") map.set(String(user.id ?? key), user);
    }
  }
  if (!map.size) return projects;

  return projects.map((project) => {
    const user = map.get(String(project.owner_id));
    if (!user) return project;
    const next = { ...project };
    const country = countryFromUser(user);
    if (country) {
      next.location = {
        ...(project.location || {}),
        country: { ...(project.location?.country || {}), name: country }
      };
    }
    const overall = Number(user.reputation?.entire_history?.overall);
    if (Number.isFinite(overall)) next.owner_reputation = overall;
    const name = user.public_name || user.display_name || user.username || "";
    if (name) next.owner_name = name;
    return next;
  });
}

export function normalizeProject(project) {
  if (!project || project.id == null) return null;
  if (project.deleted || project.nonpublic || project.status !== "active") return null;

  const description = project.description || project.preview_description || "";
  const skills = [];
  const seenSkills = new Set();
  for (const job of project.jobs || []) {
    const name = String(job?.name || "").trim();
    const key = name.toLowerCase();
    if (!name || seenSkills.has(key)) continue;
    seenSkills.add(key);
    skills.push(name);
  }

  const submittedSeconds = Number(project.time_submitted || project.submitdate || 0);
  const updatedSeconds = Number(project.time_updated || submittedSeconds || 0);
  const bidAvg = Number(project.bid_stats?.bid_avg);
  const rating = Number(project.owner_reputation);

  return {
    id: String(project.id),
    title: String(project.title || "Untitled project").trim(),
    description: String(description).slice(0, 8000),
    url: projectUrl(project),
    type: project.type === "hourly" ? "hourly" : "fixed",
    currency: project.currency?.code || "USD",
    budgetMin: numberOrNull(project.budget?.minimum),
    budgetMax: numberOrNull(project.budget?.maximum),
    skills,
    language: project.language || "",
    country: project.location?.country?.name || "",
    bids: Number(project.bid_stats?.bid_count) || 0,
    bidAvg: Number.isFinite(bidAvg) ? bidAvg : null,
    rating: Number.isFinite(rating) ? rating : null,
    clientName: String(project.owner_name || "").trim(),
    submitted: submittedSeconds > 0 ? submittedSeconds * 1000 : Date.now(),
    updated: updatedSeconds > 0 ? updatedSeconds * 1000 : Date.now(),
    status: "active",
    urgent: !!(project.urgent || project.upgrades?.urgent)
  };
}

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

async function fetchActiveProjects({ query, token, limit }) {
  const url = new URL(ACTIVE_URL);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("full_description", "true");
  url.searchParams.set("job_details", "true");
  url.searchParams.set("user_details", "true");
  url.searchParams.set("user_country_details", "true");
  if (query) {
    url.searchParams.set("query", query);
    url.searchParams.set("or_search_query", "true");
  }

  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(url, { headers, signal: timeoutSignal(20000) });
  } catch (error) {
    if (isTimeout(error)) throw new Error("Freelancer took too long to answer.");
    throw new Error("Could not reach Freelancer. Check your connection.");
  }

  if (response.status === 429) {
    throw new Error("Freelancer rate limited the extension. Increase the poll interval.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error("Freelancer refused the request. You can add an OAuth token under Advanced.");
  }

  const data = await readJson(response);
  if (!response.ok) {
    throw new Error(data.message || data.error_code || `Freelancer returned HTTP ${response.status}.`);
  }
  if (data.status && data.status !== "success") {
    throw new Error(data.message || "Freelancer could not return projects.");
  }

  const projects = attachUsers(data.result?.projects || [], data.result?.users);
  return projects;
}

export async function fetchProjects(settings, { scan = false } = {}) {
  const keywords = splitList(settings.keywords).slice(0, 3);
  const queries = scan && keywords.length ? ["", ...keywords] : [""];
  const pages = await Promise.all(
    queries.map(async (query) => {
      try {
        return await fetchActiveProjects({
          query,
          token: settings.freelancerToken,
          limit: query ? 30 : 100
        });
      } catch (error) {
        if (!query) throw error;
        return [];
      }
    })
  );

  const byId = new Map();
  for (const projects of pages) {
    for (const project of projects) {
      const job = normalizeProject(project);
      if (job) byId.set(job.id, job);
    }
  }
  return [...byId.values()];
}

function budgetOverlaps(job, settings) {
  const floor = job.budgetMin ?? job.budgetMax;
  const ceiling = job.budgetMax ?? job.budgetMin;
  if (settings.minBudget != null && (ceiling == null || ceiling < settings.minBudget)) return false;
  if (settings.maxBudget != null && (floor == null || floor > settings.maxBudget)) return false;
  return true;
}

function skillHit(wanted, have) {
  const needle = fold(wanted);
  const hay = fold(have);
  if (needle.length < 2 || hay.length < 2) return false;
  return hay.includes(needle) || needle.includes(hay);
}

export function jobMatches(job, settings) {
  if (!job) return false;
  if (settings.projectType && settings.projectType !== "any" && job.type !== settings.projectType) {
    return false;
  }

  const languages = splitList(settings.languages).map((item) => item.toLowerCase());
  if (languages.length && !languages.includes(String(job.language || "").toLowerCase())) return false;
  if (settings.maxBids != null && job.bids > settings.maxBids) return false;
  if (!budgetOverlaps(job, settings)) return false;

  const skills = splitList(settings.skills);
  if (skills.length && !skills.some((skill) => job.skills.some((name) => skillHit(skill, name)))) {
    return false;
  }

  const haystack = fold(`${job.title}\n${job.description}\n${job.skills.join("\n")}`);
  const keywords = splitList(settings.keywords);
  if (keywords.length && !keywords.some((word) => haystack.includes(fold(word)))) return false;

  const excluded = splitList(settings.excludeKeywords);
  if (excluded.some((word) => word.length > 1 && haystack.includes(fold(word)))) return false;
  return true;
}

export async function fetchClientPlace(job) {
  if (!job?.url || job.country) return job;
  let response;
  try {
    response = await fetch(job.url, {
      headers: { Accept: "text/html" },
      signal: timeoutSignal(20000)
    });
  } catch {
    return job;
  }
  if (!response.ok) return job;
  const html = await response.text();
  const start = html.indexOf('"client":{');
  if (start < 0) return job;
  const slice = html.slice(start, start + 800);
  const addressMatch = slice.match(/"address":(\{[^}]*\})/);
  let country = job.country || "";
  let city = job.city || "";
  if (addressMatch) {
    try {
      const address = JSON.parse(addressMatch[1]);
      if (address.country) country = String(address.country);
      if (address.city) city = String(address.city);
    } catch {
      // The list feed had no country, and this page did not include a readable address.
    }
  }
  const ratingMatch = slice.match(/"average":(-?\d+(?:\.\d+)?)/);
  const rating = ratingMatch ? Number(ratingMatch[1]) : job.rating;
  return {
    ...job,
    country,
    city,
    rating: Number.isFinite(rating) ? rating : job.rating
  };
}

export async function attachClientPlaces(jobs) {
  const results = new Array(jobs.length);
  let cursor = 0;
  async function take() {
    while (cursor < jobs.length) {
      const index = cursor;
      cursor += 1;
      const job = jobs[index];
      try {
        results[index] = await fetchClientPlace(job);
      } catch {
        results[index] = job;
      }
    }
  }
  const workers = Math.min(3, jobs.length);
  await Promise.all(Array.from({ length: workers }, () => take()));
  return results;
}
