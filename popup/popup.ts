import { parseAspectRatio } from "../src/core/aspect-ratio";
import { loadSettings, saveSettings } from "../src/infrastructure/settings";

const enabledInput = document.querySelector<HTMLInputElement>("#enabled")!;
const ratioInput = document.querySelector<HTMLSelectElement>("#ratio")!;
const status = document.querySelector<HTMLElement>("#status")!;
const stateDot = document.querySelector<HTMLElement>("#state-dot")!;
const stateTitle = document.querySelector<HTMLElement>("#state-title")!;
const stateDetails = document.querySelector<HTMLElement>("#state-details")!;
const metrics = document.querySelector<HTMLElement>("#metrics")!;
const metricSource = document.querySelector<HTMLElement>("#metric-source")!;
const metricMode = document.querySelector<HTMLElement>("#metric-mode")!;
const metricTarget = document.querySelector<HTMLElement>("#metric-target")!;
const metricAi = document.querySelector<HTMLElement>("#metric-ai")!;
const errorReportingInput = document.querySelector<HTMLInputElement>("#error-reporting")!;
const reportStatus = document.querySelector<HTMLElement>("#report-status")!;

interface Diagnostics {
  phase: "idle" | "ready" | "cropping" | "fallback";
  playerDetected: boolean;
  fullscreen: boolean;
  sourceRatio: string | null;
  targetRatio: string;
  message: string;
  faceCount: number;
  motionScore: number;
  modelStatus: "loading" | "ready" | "fallback";
  modelError: string | null;
  personCount: number;
  objectCount: number;
  objectModelStatus: "loading" | "ready" | "fallback";
  textRegionCount: number;
  uiScore: number;
  compositionPan: number;
  compositionReason: "face" | "person" | "object" | "text" | "ui" | "gesture" | "saliency" | "memory" | "center";
  compositionLocked: boolean;
  compositionIntent: "single-person" | "conversation" | "presentation" | "demonstration" | "object" | "general";
  motionVelocity: number;
  cameraMoving: boolean;
  gazeDirection: number;
  speakerScore: number;
  gestureScore: number;
  saliencyPan: number;
  saliencyScore: number;
  advancedModelStatus: "loading" | "ready" | "fallback";
  sceneChangeScore: number;
  cacheStatus: "idle" | "hit" | "miss" | "error";
  cachedPoints: number;
  performanceMode: "fast" | "normal" | "idle" | "degraded";
  analysisInterval: number;
  inferenceCost: number;
  failsafeState: "healthy" | "degraded" | "fallback";
  consecutiveFailures: number;
}

const modeLabels: Record<Diagnostics["performanceMode"], string> = {
  fast: "Быстрый",
  normal: "Обычный",
  idle: "Ожидание",
  degraded: "Экономный",
};

function updateEnabledState(enabled: boolean): void {
  document.body.classList.toggle("is-disabled", !enabled);
}

function showDiagnostics(diagnostics?: Diagnostics): void {
  if (!diagnostics) return;
  stateDot.dataset.phase = diagnostics.phase;
  stateTitle.textContent = diagnostics.message;
  metrics.hidden = !diagnostics.playerDetected;

  if (!diagnostics.playerDetected) {
    stateDetails.textContent = "Плеер не найден. Открой обычный ролик YouTube и обнови вкладку.";
    return;
  }

  metricSource.textContent = diagnostics.sourceRatio ?? "—";
  metricMode.textContent = modeLabels[diagnostics.performanceMode];
  metricTarget.textContent = diagnostics.targetRatio;
  metricAi.textContent = diagnostics.modelStatus === "ready" ? "Готов" : diagnostics.modelStatus === "loading" ? "Загрузка" : "Резерв";

  stateDetails.textContent = [
    `Smart Crop · ${diagnostics.fullscreen ? "полный экран" : "окно"}`,
    `Цель: ${diagnostics.compositionReason}, позиция ${Math.round(diagnostics.compositionPan * 100)}%${diagnostics.compositionLocked ? ", зафиксирована" : ""}`,
    `Лица: ${diagnostics.faceCount}, люди: ${diagnostics.personCount}, объекты: ${diagnostics.objectCount}, текст: ${diagnostics.textRegionCount}`,
    `Движение: ${Math.round(diagnostics.motionScore * 100)}%, сцена: ${Math.round(diagnostics.sceneChangeScore * 100)}%`,
    `Визуальное внимание: ${Math.round(diagnostics.saliencyScore * 100)}%, позиция ${Math.round(diagnostics.saliencyPan * 100)}%`,
    `Анализ: ${diagnostics.analysisInterval} мс, обработка: ${Math.round(diagnostics.inferenceCost)} мс`,
    `Защита: ${diagnostics.failsafeState}, кэш: ${diagnostics.cacheStatus}/${diagnostics.cachedPoints}`,
  ].join(" · ");

  if (diagnostics.modelStatus === "fallback" && diagnostics.modelError) {
    stateDetails.textContent = `AI работает в резервном режиме: ${diagnostics.modelError}`;
  }
  stateDetails.title = diagnostics.modelError ?? "";
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function send(message: Record<string, unknown>): Promise<void> {
  const tab = await getActiveTab();
  if (!tab?.id || !tab.url?.startsWith("https://www.youtube.com/")) {
    status.textContent = "Открой обычный ролик YouTube";
    stateTitle.textContent = "YouTube не открыт";
    metrics.hidden = true;
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, message);
    status.textContent = response?.status ?? "Готово";
    showDiagnostics(response?.diagnostics);
  } catch {
    status.textContent = "Обнови вкладку YouTube";
    stateTitle.textContent = "Нет связи с плеером";
    stateDot.dataset.phase = "fallback";
    metrics.hidden = true;
  }
}

loadSettings().then(({ enabled, ratio, errorReportingEnabled }) => {
  enabledInput.checked = enabled;
  ratioInput.value = ratio;
  errorReportingInput.checked = errorReportingEnabled;
  reportStatus.textContent = errorReportingEnabled ? "Журнал включён" : "Журнал выключен";
  updateEnabledState(enabled);
  status.textContent = enabled ? `${ratio} включён` : "Расширение выключено";
  void send({ type: "FRAME43_GET_STATUS" });
});

enabledInput.addEventListener("change", async () => {
  const enabled = enabledInput.checked;
  updateEnabledState(enabled);
  await saveSettings({ enabled });
  await send({ type: "FRAME43_SET_ENABLED", enabled });
});

ratioInput.addEventListener("change", async () => {
  const ratio = parseAspectRatio(ratioInput.value);
  await saveSettings({ ratio });
  await send({ type: "FRAME43_SET_RATIO", ratio });
});

errorReportingInput.addEventListener("change", async () => {
  const errorReportingEnabled = errorReportingInput.checked;
  await saveSettings({ errorReportingEnabled });
  if (!errorReportingEnabled) {
    await chrome.runtime.sendMessage({ type: "FRAME43_ERROR_CLEAR" });
    reportStatus.textContent = "Журнал выключен и очищен";
  } else {
    reportStatus.textContent = "Журнал включён — данные остаются на устройстве";
  }
});

document.querySelector("#copy-report")!.addEventListener("click", async () => {
  if (!errorReportingInput.checked) {
    reportStatus.textContent = "Сначала включи журнал";
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: "FRAME43_ERROR_GET" });
  const reports = Array.isArray(response?.reports) ? response.reports : [];
  const report = JSON.stringify({
    product: "Frame43",
    version: chrome.runtime.getManifest().version,
    generatedAt: new Date().toISOString(),
    reports,
  }, null, 2);
  try {
    await navigator.clipboard.writeText(report);
    reportStatus.textContent = `Скопировано записей: ${reports.length}`;
  } catch {
    reportStatus.textContent = "Не удалось скопировать отчёт";
  }
});

document.querySelector("#clear-report")!.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "FRAME43_ERROR_CLEAR" });
  reportStatus.textContent = "Журнал очищен";
});

document.querySelector("#left")!.addEventListener("click", () => send({ type: "FRAME43_PAN", delta: -0.1 }));
document.querySelector("#center")!.addEventListener("click", () => send({ type: "FRAME43_CENTER" }));
document.querySelector("#right")!.addEventListener("click", () => send({ type: "FRAME43_PAN", delta: 0.1 }));

window.setInterval(() => void send({ type: "FRAME43_GET_STATUS" }), 1000);
