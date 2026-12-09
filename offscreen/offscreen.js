const worker = new Worker("refresh-worker.js");

worker.onmessage = () => {
  chrome.runtime.sendMessage({ type: "refresh-tick" }).catch(() => {});
};

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "set-refresh-interval") {
    worker.postMessage({ ms: message.ms });
  }
});
