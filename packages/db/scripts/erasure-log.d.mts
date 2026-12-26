export const LOG_FILE_NAME: string;
export function isUuid(value: unknown): boolean;
export function formatLogDate(date: Date | string): string;
export function parseErasureLog(text: unknown): { entries: Map<string, string>; invalid: number };
export function mergeErasureLog(
  existing: Map<string, string>,
  rows: { user_id: unknown; erased_at: unknown }[],
): { entries: Map<string, string>; added: number; skipped: number };
export function formatErasureLog(entries: Map<string, string>): string;
export function writeLogFile(dir: string, text: string): string;
export function exportErasureLog(options: {
  dir: string;
  fetchRows: () => Promise<{ user_id: unknown; erased_at: unknown }[]>;
  dryRun?: boolean;
}): Promise<{ fromDatabase: number; inFile: number; added: number; total: number; droppedFromFile: number; skippedRows: number; written: boolean }>;
