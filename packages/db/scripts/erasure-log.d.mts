export const LOG_FILE_NAME: string;
export function isUuid(value: unknown): boolean;
export function formatLogDate(date: Date | string): string;
export function parseErasureLog(text: unknown): { entries: Map<string, string>; invalid: number; invalidLines: string[] };
export function mergeErasureLog(
  existing: Map<string, string>,
  rows: { user_id: unknown; erased_at: unknown }[],
): { entries: Map<string, string>; added: number; skipped: number };
export function formatErasureLog(entries: Map<string, string>, extraLines?: string[]): string;
export const LOG_RETENTION_DAYS: number;
export const MAX_BACKUP_AGE_DAYS: number;
export function expireEntries(entries: Map<string, string>, now?: Date, days?: number): { entries: Map<string, string>; expired: number };
export function findOldBackups(names: string[], now?: Date, days?: number): string[];
export function writeLogFile(dir: string, text: string): string;
export function exportErasureLog(options: {
  dir: string;
  fetchRows: () => Promise<{ user_id: unknown; erased_at: unknown }[]>;
  dryRun?: boolean;
  expire?: boolean;
  keepInvalid?: boolean;
  now?: Date;
}): Promise<{ fromDatabase: number; inFile: number; added: number; expired: number; total: number; keptInvalid: number; skippedRows: number; written: boolean }>;
