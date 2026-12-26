export interface AuditRow {
  check_id: string;
  status: string;
  detail: string;
}
export function selectOnly(sqlText: string): string;
export function judgeMigrations(journal: { entries?: { when: number; tag: string }[] } | null | undefined, applied: { created_at: string | number | bigint }[]): AuditRow;
export function judgeBuckets(table: { present: boolean; hidden: boolean | null } | undefined, buckets: { id: string; public: boolean | null }[]): AuditRow;
export function readBuckets(sql: (strings: TemplateStringsArray) => Promise<object[]>): Promise<AuditRow>;
export function formatRows(rows: AuditRow[], withDetail?: boolean): string[];
export function summarize(rows: AuditRow[]): { failed: string[]; passed: number; floorFailed: boolean };
