const endpoint = process.env.FRAME43_CDP ?? "http://127.0.0.1:9223";
const videos = [
  { name: "Chernets", url: "https://www.youtube.com/watch?v=y5bsNdQFoyo" },
  { name: "FrameTamer", url: "https://www.youtube.com/watch?v=L3SbhTRM01c" },
];

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

class CdpClient {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.pending = new Map();
    this.nextId = 1;
    this.ready = new Promise((resolve, reject) => {
      this.socket.onopen = resolve;
      this.socket.onerror = reject;
    });
    this.socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (!message.id) return;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    };
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.socket.close();
  }
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
  return response.result.value;
}

let targets = await (await fetch(`${endpoint}/json/list`)).json();
const controlTarget = targets.find(
  (target) => target.type === "service_worker" && target.url.endsWith("/src/background.js"),
);
const pageTarget = targets.find((target) => target.type === "page" && !target.url.startsWith("chrome-extension://"));
if (!pageTarget || !controlTarget) throw new Error("Page or Frame43 control target is unavailable");

const page = new CdpClient(pageTarget.webSocketDebuggerUrl);
const worker = new CdpClient(controlTarget.webSocketDebuggerUrl);
await Promise.all([page.send("Page.enable"), page.send("Runtime.enable"), worker.send("Runtime.enable")]);

const version = await evaluate(worker, `(async () => {
  await chrome.storage.local.set({ enabled: true, ratio: "4:3", errorReportingEnabled: true });
  return chrome.runtime.getManifest().version;
})()`);

async function getStatus() {
  return evaluate(worker, `(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://www.youtube.com/*" });
    if (!tab?.id) return { error: "youtube-tab-not-found" };
    try { return await chrome.tabs.sendMessage(tab.id, { type: "FRAME43_GET_STATUS" }); }
    catch (error) { return { error: String(error) }; }
  })()`);
}

async function inspectVideo() {
  return evaluate(page, `(() => {
    const video = document.querySelector("#movie_player video.html5-main-video");
    const player = document.querySelector("#movie_player");
    if (!video) return { found: false, title: document.title };
    return {
      found: true,
      title: document.title,
      readyState: video.readyState,
      source: [video.videoWidth, video.videoHeight],
      active: video.getAttribute("data-frame43"),
      clipPath: video.style.clipPath,
      width: video.style.width,
      height: video.style.height,
      left: video.style.left,
      top: video.style.top,
      objectFit: video.style.objectFit,
      objectPosition: video.style.objectPosition,
      fullscreenClass: player?.classList.contains("ytp-fullscreen") ?? false,
    };
  })()`);
}

const results = [];
for (const videoCase of videos) {
  await page.send("Page.navigate", { url: videoCase.url });
  await wait(8000);
  await evaluate(page, `(async () => {
    const video = document.querySelector("#movie_player video.html5-main-video");
    if (!video) return false;
    video.muted = true;
    try { await video.play(); } catch {}
    return true;
  })()`);
  await wait(5000);

  const normal43 = { layout: await inspectVideo(), status: await getStatus() };
  await evaluate(worker, `(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://www.youtube.com/*" });
    await chrome.storage.local.set({ ratio: "5:4" });
    return tab?.id ? chrome.tabs.sendMessage(tab.id, { type: "FRAME43_SET_RATIO", ratio: "5:4" }) : null;
  })()`);
  await wait(1500);
  const normal54 = { layout: await inspectVideo(), status: await getStatus() };

  await evaluate(page, `(() => {
    const video = document.querySelector("#movie_player video.html5-main-video");
    const player = document.querySelector("#movie_player");
    if (video && Number.isFinite(video.duration)) video.currentTime = Math.min(45, Math.max(5, video.duration / 4));
    player?.classList.add("ytp-fullscreen");
    return true;
  })()`);
  await wait(2500);
  const fullscreen54 = { layout: await inspectVideo(), status: await getStatus() };
  results.push({ name: videoCase.name, url: videoCase.url, normal43, normal54, fullscreen54 });
}

const localErrors = await evaluate(worker, `(async () => {
  const values = await chrome.storage.local.get({ localErrorReports: [] });
  return values.localErrorReports;
})()`);

page.close();
worker.close();
console.log(JSON.stringify({ version, results, localErrors }, null, 2));
