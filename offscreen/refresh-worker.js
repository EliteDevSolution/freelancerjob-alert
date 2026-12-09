let timer = null;

self.onmessage = (event) => {
  const ms = Number(event.data?.ms);
  if (!Number.isFinite(ms) || ms < 1000) return;
  clearInterval(timer);
  timer = setInterval(() => postMessage({ type: "tick" }), ms);
};
