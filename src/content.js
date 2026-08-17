const state = {
  enabled: false,
  ratio: "4:3",
  pan: 0.5,
  video: null,
  original: null,
};

function findVideo() {
  return document.querySelector("#movie_player video.html5-main-video");
}

function saveOriginal(video) {
  if (state.video === video && state.original) return;

  restore();
  state.video = video;
  state.original = {
    clipPath: video.style.clipPath,
    transition: video.style.transition,
    transform: video.style.transform,
    transformOrigin: video.style.transformOrigin,
  };
}

function restore() {
  if (!state.video || !state.original) return;
  state.video.style.clipPath = state.original.clipPath;
  state.video.style.transition = state.original.transition;
  state.video.style.transform = state.original.transform;
  state.video.style.transformOrigin = state.original.transformOrigin;
  state.video.removeAttribute("data-frame43");
  state.video = null;
  state.original = null;
}

function applyCrop() {
  if (!state.enabled) {
    restore();
    return "Выключено";
  }

  const video = findVideo();
  if (!video || !video.videoWidth || !video.videoHeight) {
    restore();
    return "Видео пока не готово";
  }

  const sourceRatio = video.videoWidth / video.videoHeight;
  const targetRatio = state.ratio === "5:4" ? 5 / 4 : 4 / 3;
  if (sourceRatio <= targetRatio) {
    restore();
    return `Видео уже ${state.ratio} или уже`;
  }

  saveOriginal(video);
  const visibleFraction = targetRatio / sourceRatio;
  const hiddenFraction = 1 - visibleFraction;
  const left = hiddenFraction * state.pan * 100;
  const right = hiddenFraction * (1 - state.pan) * 100;

  const fullscreen = Boolean(document.fullscreenElement);
  const fullscreenRatio = window.innerWidth / window.innerHeight;
  const targetMatchesScreen = Math.abs(fullscreenRatio - targetRatio) <= 0.08;

  if (fullscreen && targetMatchesScreen) {
    const scale = sourceRatio / targetRatio;
    video.style.transition = "transform 220ms ease-out";
    video.style.clipPath = "none";
    video.style.transformOrigin = `${(state.pan * 100).toFixed(1)}% 50%`;
    video.style.transform = `scale(${scale.toFixed(5)})`;
  } else {
    video.style.transition = "clip-path 220ms ease-out";
    video.style.transform = state.original?.transform ?? "";
    video.style.transformOrigin = state.original?.transformOrigin ?? "";
    video.style.clipPath = `inset(0 ${right.toFixed(3)}% 0 ${left.toFixed(3)}%)`;
  }
  video.setAttribute("data-frame43", "active");
  return `${state.ratio} включён`;
}

function setPan(value) {
  state.pan = Math.max(0, Math.min(1, value));
  return applyCrop();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "FRAME43_SET_ENABLED") {
    state.enabled = Boolean(message.enabled);
    sendResponse({ status: applyCrop() });
  } else if (message.type === "FRAME43_SET_RATIO") {
    state.ratio = message.ratio === "5:4" ? "5:4" : "4:3";
    sendResponse({ status: applyCrop() });
  } else if (message.type === "FRAME43_PAN") {
    sendResponse({ status: setPan(state.pan + Number(message.delta || 0)) });
  } else if (message.type === "FRAME43_CENTER") {
    sendResponse({ status: setPan(0.5) });
  }
});

chrome.storage.local.get({ enabled: false, ratio: "4:3" }, ({ enabled, ratio }) => {
  state.enabled = enabled;
  state.ratio = ratio === "5:4" ? "5:4" : "4:3";
  applyCrop();
});

const observer = new MutationObserver(() => {
  if (state.enabled && findVideo() !== state.video) applyCrop();
});

observer.observe(document.documentElement, { childList: true, subtree: true });
window.addEventListener("resize", () => applyCrop(), { passive: true });
document.addEventListener("fullscreenchange", () => applyCrop());
