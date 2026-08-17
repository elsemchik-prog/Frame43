export interface LocalErrorReport {
  timestamp: string;
  context: string;
  message: string;
  version: string;
}

export const MAX_ERROR_REPORTS = 40;

export function sanitizeErrorText(value: unknown, maximumLength = 300): string {
  const text = value instanceof Error ? value.message : String(value ?? "Unknown error");
  return text
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maximumLength);
}

export function appendErrorReport(reports: LocalErrorReport[], report: LocalErrorReport): LocalErrorReport[] {
  return [...reports, report].slice(-MAX_ERROR_REPORTS);
}
