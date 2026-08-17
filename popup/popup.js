const enabledInput = document.querySelector("#enabled");
const ratioInput = document.querySelector("#ratio");
const status = document.querySelector("#status");

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function send(message) {
  const tab = await getActiveTab();
  if (!tab?.id || !tab.url?.startsWith("https://www.youtube.com/")) {
    status.textContent = "Открой обычный ролик YouTube";
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, message);
    status.textContent = response?.status ?? "Готово";
  } catch {
    status.textContent = "Обнови вкладку YouTube";
  }
}

chrome.storage.local.get({ enabled: false, ratio: "4:3" }, ({ enabled, ratio }) => {
  enabledInput.checked = enabled;
  ratioInput.value = ratio;
  status.textContent = enabled ? `${ratio} включён` : "Выключено";
});

enabledInput.addEventListener("change", async () => {
  const enabled = enabledInput.checked;
  await chrome.storage.local.set({ enabled });
  await send({ type: "FRAME43_SET_ENABLED", enabled });
});

ratioInput.addEventListener("change", async () => {
  const ratio = ratioInput.value;
  await chrome.storage.local.set({ ratio });
  await send({ type: "FRAME43_SET_RATIO", ratio });
});

document.querySelector("#left").addEventListener("click", () => send({ type: "FRAME43_PAN", delta: -0.1 }));
document.querySelector("#center").addEventListener("click", () => send({ type: "FRAME43_CENTER" }));
document.querySelector("#right").addEventListener("click", () => send({ type: "FRAME43_PAN", delta: 0.1 }));
