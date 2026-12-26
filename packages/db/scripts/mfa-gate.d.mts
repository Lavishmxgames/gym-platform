export function base32(text: string): Buffer;
export function totpFromKey(key: Buffer, nowMs: number, options?: { algorithm?: string; digits?: number; step?: number }): string;
export function totp(secret: string, nowMs?: number): string;
export function usableSecret(secret: unknown): boolean;
export const ASSURANCE_CODE: string;
export function isAssuranceRefusal(status: number, code: string): boolean;
export function jwtRole(key: unknown): string | null;
export function isPrivilegedKey(key: unknown): boolean;
export function judge(step: "enroll" | "challenge" | "verify", status: number, code: string): "PASS" | "FAIL" | "CONTINUE" | "INCONCLUSIVE";
