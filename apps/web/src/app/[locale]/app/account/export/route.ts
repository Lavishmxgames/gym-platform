import { CAPTCHA_FIELD, exportDocumentSchema, exportFileName, exportRequestSchema, exportTooLargeSchema, parseRetryAfter } from "@gym/shared";
import { readCaptcha } from "@/lib/captcha";
import { verifyCurrentPassword } from "@/lib/current-password";
import type { ExportError } from "@/lib/account-export";
import { trustedOrigin } from "@/lib/origin";
import { createEphemeralClient } from "@/lib/supabase/ephemeral";
import { createClient } from "@/lib/supabase/server";

// Hands over the export of the account as a download. The rules are in the database (migration 0022): the function
// export_my_data runs as the person, so row level security filters it, it needs a password sign in of the last 60 seconds,
// counts three exports per hour and measures the size before it builds anything. This route adds what only the web can do:
//   * only a POST from this site (the Origin header must match the host), nothing is read from the address
//   * the person is confirmed with getUser() and proves the current password, behind the counter of 5 per 30 minutes
//   * the proof is a sign in made with a client that keeps nothing. Its session is the one the database sees (fresh
//     password sign in), it is used for the single call and closed right after with scope local. The session of the person
//     in their browser is not replaced and not closed: closing it would sign them out
//   * the file is an attachment that is never cached, sent in chunks, with a name that holds no personal data
//   * a database statement timeout (57014) is a 503 with its own code "timeout", so the person is told to try again later
//   * the contents are never logged, not even on a failure: only a database error code is
// It does not close the other sessions: asking for a copy of your own data is not a reason to sign out your phone.

/** The export can take a while on a big account, the platform must not cut it at the default limit. */
export const maxDuration = 30;

const MAX_BODY_BYTES = 4 * 1024;
/** Size of the pieces the file is sent in, so the whole text is not held again by the response */
const CHUNK_BYTES = 64 * 1024;

const headers = (extra: Record<string, string> = {}) => ({
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  ...extra,
});

function failure(status: number, error: ExportError, extra: { retryMinutes?: number; retryAfterSeconds?: number } = {}): Response {
  const retry = extra.retryAfterSeconds ? { "Retry-After": String(extra.retryAfterSeconds) } : {};
  const body = extra.retryMinutes ? { error, retryMinutes: extra.retryMinutes } : { error };
  return new Response(JSON.stringify(body), { status, headers: headers({ "Content-Type": "application/json; charset=utf-8", ...retry }) });
}

/** Reads the body up to a limit, a form with a password is a few hundred bytes. */
async function readLimited(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The bytes of the file as a stream of pieces. */
function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.subarray(offset, offset + CHUNK_BYTES));
      offset += CHUNK_BYTES;
    },
  });
}

type RpcError = { code?: string | undefined; message?: string | undefined; details?: string | undefined } | null;

/** The database says why in a code and in the DETAIL, see migration 0022. Anything unknown is a plain failure. */
function failureOf(error: NonNullable<RpcError>): Response {
  switch (error.code) {
    case "53400": {
      const seconds = parseRetryAfter(error.details);
      return failure(429, "export_limited", seconds ? { retryMinutes: Math.max(1, Math.ceil(seconds / 60)), retryAfterSeconds: seconds } : {});
    }
    case "28000":
      return failure(403, "recent_sign_in");
    case "42501":
      return failure(401, "unauthenticated");
    case "57014":
      // statement_timeout cut the function: the transaction rolled back, nothing was built and nothing was counted
      return failure(503, "timeout");
    default:
      // A request that never got an answer has no code
      return error.code ? failure(500, "failed") : failure(503, "unavailable");
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!trustedOrigin(request.headers)) return failure(403, "bad_origin");
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return failure(400, "invalid_input");
  const text = await readLimited(request);
  if (text === null) return failure(413, "invalid_input");
  const fields = new URLSearchParams(text);
  const parsed = exportRequestSchema.safeParse({ currentPassword: fields.get("currentPassword") });
  if (!parsed.success) return failure(400, "invalid_input");
  // The proof below is a password sign in, which Supabase protects with the CAPTCHA when it is on. The token is never logged
  const captcha = readCaptcha(fields.get(CAPTCHA_FIELD));
  if (!captcha.ok) return failure(400, "captcha_required");

  const supabase = await createClient();
  // A copy of health data is sensitive: the person is confirmed with getUser(), which asks Supabase
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email) return failure(401, "unauthenticated");

  let temporary: ReturnType<typeof createEphemeralClient>;
  try {
    temporary = createEphemeralClient();
  } catch {
    return failure(503, "unavailable");
  }

  const proof = await verifyCurrentPassword(supabase, data.user.email, parsed.data.currentPassword, temporary, captcha.options);
  if (!proof.ok) {
    switch (proof.reason) {
      case "locked":
        return failure(429, "locked", { retryMinutes: proof.retryMinutes, retryAfterSeconds: proof.retryMinutes * 60 });
      case "wrong_password":
        return failure(403, "wrong_password");
      case "captcha_failed":
        return failure(400, "captcha_failed");
      case "rate_limited":
        return failure(429, "rate_limited");
      case "unavailable":
        return failure(503, "unavailable");
      default:
        return failure(500, "failed");
    }
  }

  // The temporary session is the fresh password sign in the database asks for. One call, then it is closed
  let result: { data: unknown; error: RpcError };
  try {
    result = await temporary.rpc("export_my_data");
  } catch {
    return failure(503, "unavailable");
  } finally {
    await temporary.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
  if (result.error) {
    // Only the code, never the message or the details: they could carry values
    console.error("account export refused", result.error.code ?? "no code");
    return failureOf(result.error);
  }
  // Too big for one document: a value, not an error, and it already counted as one of the three exports
  if (exportTooLargeSchema.safeParse(result.data).success) return failure(413, "too_large");
  const document = exportDocumentSchema.safeParse(result.data);
  // The document must be the one of the person who asked, a mismatch is never handed over
  if (!document.success || document.data.user_id !== data.user.id) return failure(500, "failed");

  const bytes = new TextEncoder().encode(JSON.stringify(result.data, null, 2));
  return new Response(streamOf(bytes), {
    status: 200,
    headers: headers({
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="${exportFileName(new Date())}"`,
    }),
  });
}
