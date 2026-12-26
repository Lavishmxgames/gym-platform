import { PASSWORD_ISSUES, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gym/shared";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import es from "../messages/es.json";

// The words of the password policy exist in both languages, say what is asked and never say anything about an account

const languages = { en, es } as const;

describe("password policy copy", () => {
  for (const [locale, messages] of Object.entries(languages)) {
    for (const namespace of ["Auth", "Account"] as const) {
      const t = createTranslator({ locale, messages, namespace } as never) as unknown as (key: string, values?: Record<string, number>) => string;
      const values = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };

      it(`${locale} ${namespace}: a message for every issue of the policy, with the numbers filled in`, () => {
        for (const issue of PASSWORD_ISSUES) {
          const text = t(`passwordIssues.${issue}`, values);
          expect(text.length, issue).toBeGreaterThan(10);
          expect(text, issue).not.toMatch(/\{|\}/);
        }
        expect(t("passwordIssues.too_short", values)).toContain(String(PASSWORD_MIN_LENGTH));
        expect(t("passwordIssues.too_long", values)).toContain(String(PASSWORD_MAX_LENGTH));
        expect(t("passwordHint", values)).toContain(String(PASSWORD_MIN_LENGTH));
      });
    }

    it(`${locale}: the generic answers exist and do not mention an account, an email that exists or a register`, () => {
      const auth = (messages as typeof en).Auth.errors;
      const account = (messages as typeof en).Account.passwordErrors;
      const all = [auth.weak_password, auth.invalid_input, auth.invalid_credentials, account.weak_password, ...Object.values((messages as typeof en).Auth.passwordIssues)];
      for (const text of all) {
        expect(text).toBeTruthy();
        expect(text).not.toMatch(/no existe|not exist|already|ya existe|registered|registrad|encontr|found/i);
      }
      // The old text hard coded the minimum, the number now comes from the policy
      expect(auth.invalid_input).not.toMatch(/\d/);
      expect(account.invalid_input).not.toMatch(/\d/);
    });
  }

  it("both languages have the same keys", () => {
    const keys = (value: unknown, prefix = ""): string[] =>
      typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`)) : [prefix];
    const only = (a: string[], b: string[]) => a.filter((key) => !b.includes(key) && /password/i.test(key));
    expect(only(keys(en), keys(es))).toEqual([]);
    expect(only(keys(es), keys(en))).toEqual([]);
  });
});
