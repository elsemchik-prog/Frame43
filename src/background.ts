interface CachePoint {
  time: number;
  pan: number;
  confidence: number;
  reason: string;
}

interface CacheRecord {
  key: string;
  videoId: string;
  ratio: string;
  modelVersion: string;
  updatedAt: number;
  points: CachePoint[];
}

const DATABASE_NAME = "frame43-cache";
const STORE_NAME = "timelines";
const MAX_POINTS = 1200;
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const ERROR_REPORTS_KEY = "localErrorReports";

async function storeError(message: Record<string, unknown>): Promise<boolean> {
  const values = await chrome.storage.local.get({ errorReportingEnabled: false, [ERROR_REPORTS_KEY]: [] });
  if (!values.errorReportingEnabled) return false;
  const reports = Array.isArray(values[ERROR_REPORTS_KEY]) ? values[ERROR_REPORTS_KEY] as LocalErrorReport[] : [];
  const report: LocalErrorReport = {
    timestamp: new Date().toISOString(),
    context: sanitizeErrorText(message.context, 64),
    message: sanitizeErrorText(message.message),
    version: chrome.runtime.getManifest().version,
  };
  const previous = reports.at(-1);
  if (
    previous?.context === report.context &&
    previous.message === report.message &&
    Date.now() - Date.parse(previous.timestamp) < 60_000
  ) return false;
  await chrome.storage.local.set({ [ERROR_REPORTS_KEY]: appendErrorReport(reports, report) });
  return true;
}

async function getErrors(): Promise<LocalErrorReport[]> {
  const values = await chrome.storage.local.get({ [ERROR_REPORTS_KEY]: [] });
  return Array.isArray(values[ERROR_REPORTS_KEY]) ? values[ERROR_REPORTS_KEY] as LocalErrorReport[] : [];
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getRecord(key: string): Promise<CacheRecord | null> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key);
    request.onsuccess = () => {
      const record = request.result as CacheRecord | undefined;
      resolve(record && Date.now() - record.updatedAt <= MAX_AGE ? record : null);
    };
    request.onerror = () => reject(request.error);
  });
}

async function putPoint(message: Record<string, unknown>): Promise<void> {
  const videoId = String(message.videoId);
  const ratio = String(message.ratio);
  const modelVersion = String(message.modelVersion);
  const point = message.point as CachePoint;
  const key = `${videoId}:${ratio}:${modelVersion}`;
  const existing = await getRecord(key);
  const points = existing?.points ? [...existing.points] : [];
  const bucket = Math.round(point.time / 2) * 2;
  const normalized = { ...point, time: bucket };
  const index = points.findIndex((item) => item.time === bucket);
  if (index >= 0) points[index] = normalized;
  else points.push(normalized);
  points.sort((left, right) => left.time - right.time);
  if (points.length > MAX_POINTS) points.splice(0, points.length - MAX_POINTS);

  const record: CacheRecord = { key, videoId, ratio, modelVersion, updatedAt: Date.now(), points };
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(record);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

chrome.runtime.onMessage.addListener((message: Record<string, unknown>, _sender, sendResponse) => {
  if (message.type === "FRAME43_ERROR_LOG") {
    storeError(message).then((stored) => sendResponse({ stored })).catch(() => sendResponse({ stored: false }));
    return true;
  }
  if (message.type === "FRAME43_ERROR_GET") {
    getErrors().then((reports) => sendResponse({ reports })).catch(() => sendResponse({ reports: [] }));
    return true;
  }
  if (message.type === "FRAME43_ERROR_CLEAR") {
    chrome.storage.local.remove(ERROR_REPORTS_KEY).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === "FRAME43_CACHE_GET") {
    const key = `${message.videoId}:${message.ratio}:${message.modelVersion}`;
    getRecord(key).then((record) => sendResponse({ record })).catch(() => sendResponse({ record: null }));
    return true;
  }
  if (message.type === "FRAME43_CACHE_PUT") {
    putPoint(message).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});
import { appendErrorReport, sanitizeErrorText, type LocalErrorReport } from "./diagnostics/error-reporting";
