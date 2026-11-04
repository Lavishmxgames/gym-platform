// Receives browser reports of Content Security Policy violations. It is public by design, so it trusts nothing:
// the body is read as a stream and cut at a byte limit, only a few known fields are logged, query strings are
// dropped, ids in paths are masked, and the number of log lines per minute is capped.

const MAX_BYTES = 8 * 1024;
const MAX_LOGS_PER_MINUTE = 30;
const DIRECTIVE = /^[a-z-]{1,40}$/;
const DISPOSITIONS = new Set(["enforce", "report"]);
const FIELDS = ["violated-directive", "effective-directive", "blocked-uri", "document-uri"] as const;

let windowStart = 0;
let logged = 0;

function allowLog(now = Date.now()): boolean {
  // A clock that goes backwards also starts a new window
  if (now < windowStart || now - windowStart >= 60_000) {
    if (logged > MAX_LOGS_PER_MINUTE) console.warn("csp reports suppressed", logged - MAX_LOGS_PER_MINUTE);
    windowStart = now;
    logged = 0;
  }
  logged += 1;
  return logged <= MAX_LOGS_PER_MINUTE;
}

/** Keeps the origin and a path where uuids and numbers are masked, workout ids must not reach the logs */
function cleanUri(value: unknown): string {
  if (typeof value !== "string") return "";
  const [base = ""] = value.split(/[?#]/);
  return base
    .replace(/\/\/[^/@]*@/, "//")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
    .replace(/\/\d+(?=\/|$)/g, "/:id")
    .slice(0, 200);
}

async function readLimited(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response(null, { status: 413 });

  let text: string | null;
  try {
    text = await readLimited(request);
  } catch {
    // The client dropped the connection while sending
    return new Response(null, { status: 400 });
  }
  if (text === null) return new Response(null, { status: 413 });

  try {
    const body = JSON.parse(text) as Record<string, unknown>;
    const report = (body["csp-report"] ?? {}) as Record<string, unknown>;
    const summary: Record<string, string> = {};
    for (const field of FIELDS) {
      const value = report[field];
      summary[field] = field.endsWith("directive")
        ? typeof value === "string" && DIRECTIVE.test(value.split(" ")[0] ?? "") ? (value.split(" ")[0] ?? "") : ""
        : cleanUri(value);
    }
    const disposition = report["disposition"];
    summary["disposition"] = typeof disposition === "string" && DISPOSITIONS.has(disposition) ? disposition : "";
    if (allowLog()) console.warn("csp violation", JSON.stringify(summary));
  } catch {
    // A malformed report is ignored
  }
  return new Response(null, { status: 204 });
}
