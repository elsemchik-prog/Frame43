import { parseAspectRatio, type AspectRatio } from "../core/aspect-ratio";

export interface StoredSettings {
  enabled: boolean;
  ratio: AspectRatio;
  errorReportingEnabled: boolean;
}

export async function loadSettings(): Promise<StoredSettings> {
  const values = await chrome.storage.local.get({ enabled: false, ratio: "4:3", errorReportingEnabled: false });
  return {
    enabled: Boolean(values.enabled),
    ratio: parseAspectRatio(values.ratio),
    errorReportingEnabled: Boolean(values.errorReportingEnabled),
  };
}

export async function saveSettings(settings: Partial<StoredSettings>): Promise<void> {
  await chrome.storage.local.set(settings);
}
