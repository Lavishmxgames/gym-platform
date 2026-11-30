export interface RestoreSummary {
  tables: Record<string, number>;
  facts: Record<string, number>;
  noRls: string[];
}
export const SUPABASE_ROLES: string[];
export const VOLATILE_TABLES: string[];
export function redactMessage(message: string): string;
export function parseRestoreErrors(stderr: string): { message: string; count: number }[];
export function judgeRestore(restored: RestoreSummary, source?: RestoreSummary | null): { problems: string[]; notes: string[]; compared: number };
export function parseRestoreArgs(args: string[]): { file: string; compare: boolean } | null;
