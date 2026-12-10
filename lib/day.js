export function localDayKey(ms = Date.now()) {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function sentTodayCount(meta, jobs = [], now = Date.now()) {
  const date = localDayKey(now);
  if (meta?.sentToday?.date === date) return Number(meta.sentToday.count) || 0;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return jobs.filter((job) => Number(job.foundAt) >= start.getTime()).length;
}

export function addSentToday(meta, amount, jobs = [], now = Date.now()) {
  const date = localDayKey(now);
  if (meta?.sentToday?.date === date) {
    return { date, count: (Number(meta.sentToday.count) || 0) + amount };
  }
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const already = jobs.filter((job) => Number(job.foundAt) >= start.getTime()).length;
  return { date, count: already + amount };
}
