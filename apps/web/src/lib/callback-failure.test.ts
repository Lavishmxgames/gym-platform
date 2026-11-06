import { describe, expect, it } from "vitest";
import { CALLBACK_FAILURES, classifyCallbackFailure, parseCallbackFailure } from "./callback-failure";

describe("callback failures", () => {
  it("tells the cases apart from the code of Supabase", () => {
    expect(classifyCallbackFailure({ code: "pkce_code_verifier_not_found", status: 400 })).toBe("callback_browser");
    expect(classifyCallbackFailure({ code: "otp_expired", status: 403 })).toBe("callback_expired");
    expect(classifyCallbackFailure({ status: 502 })).toBe("callback_unavailable");
    expect(classifyCallbackFailure({ code: "validation_failed", status: 400 })).toBe("callback");
    expect(classifyCallbackFailure(null)).toBe("callback");
    expect(classifyCallbackFailure(undefined)).toBe("callback");
  });

  it("only believes the values it can produce when it reads them back from the address", () => {
    for (const value of CALLBACK_FAILURES) expect(parseCallbackFailure(value)).toBe(value);
    for (const value of ["", "CALLBACK", "callback_other", "<script>", undefined, null, 1, ["callback"], "__proto__", "toString"]) {
      expect(parseCallbackFailure(value), String(value)).toBeNull();
    }
  });
});
