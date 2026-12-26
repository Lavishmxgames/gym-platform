Español: [cookie-theft.es.md](cookie-theft.es.md)

# Cookie theft review

* Issue 42, item 11 of 23 of the threat list. Whoever steals a session cookie signs in as that person
* The guard test is `apps/web/src/cookie-theft.test.ts`. Session lifetime and hijacking are in [session-security.md](session-security.md)
* Related: [security.md](security.md), ADR 0007 (server only session), ADR 0008 (CSP), ADR 0020 (Turnstile)

## Cookies the app sets

| Cookie | Set by | HttpOnly | Secure | SameSite | Holds |
| --- | --- | --- | --- | --- | --- |
| Supabase session (`sb-*-auth-token`, chunks and the code verifier) | `@supabase/ssr` through `lib/supabase/server.ts` and `lib/supabase/proxy.ts` | yes | production | lax | the session tokens |
| `NEXT_LOCALE` | next-intl in the proxy | no, next-intl cannot set it | production | lax | `es` or `en` only |

* Both are site wide (`Path=/`) and carry no `Domain`, so they stay on the host that set them
* The session options live in one place, `sessionCookieOptions` in `apps/web/src/lib/supabase/cookies.ts`. The test fails if a Supabase client is built without them
* The app source never reads or writes `document.cookie`, `localStorage`, `sessionStorage` or IndexedDB, and there is no browser Supabase client. The session tokens are never readable from JavaScript
* This does not cover the locale cookie: next-intl writes `NEXT_LOCALE` with `document.cookie` on client side navigation. It holds only `es` or `en`
* The locale cookie is not a secret. Its value can only be a known locale. It is Secure in production since this review
* A new place that sets a cookie must be added to the test with the reason

## Third party origins and scripts

| Origin | Directives | Why |
| --- | --- | --- |
| `https://challenges.cloudflare.com` | `frame-src`, `connect-src`, and the `api.js` script loaded with the nonce | Cloudflare Turnstile CAPTCHA, optional, present only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set (ADR 0020) |

* Nothing else: no analytics, tag manager, chat, remote image or remote font. `next/font` hosts the fonts at build time
* The browser talks only to this site. Supabase calls go through the server, so `connect-src` has no Supabase host
* `img-src` allows `blob:` and `data:` for local images only. No wildcard, no `https:` scheme source
* The test fails when a new origin appears in the policy or in the source, when a script tag or `next/script` is added, or when an analytics package is installed

## Content Security Policy readiness

* Today the policy only reports. The switch is one variable: `CSP_ENFORCE=true`. Setting it back to anything else reverts it
* Done in this review: `script-src-attr 'none'`, because the app has no inline event handler attribute. It does not cover `javascript:` URLs, and React form actions contain such a string, so the sign up and forgot password check below must cover it
* Already in place: nonce per request, `strict-dynamic`, no `unsafe-inline`, no `unsafe-eval` in production, `object-src 'none'`, `base-uri`, `form-action` and `frame-ancestors` locked
* The app has no `style={}` attributes, which is why `style-src` can stay nonce only
* Zod runs with `jitless` in the browser, so the `eval` probe of issue 18 is gone. This was confirmed on a production build on 2026-12-06
* Not changed on purpose: blocking mode. The evidence is not complete

### What is missing before enforcing

* The sign up and forgot password screens were not checked in blocking mode, including the form submit and `script-src-attr`
* The real Turnstile key was not checked, the test key always passes
* Production reports were not gathered. The report endpoint logs `csp violation` lines in Vercel

### Steps for the owner

* In Vercel, open the Production logs and filter by `csp violation`. Browse sign in, sign up, forgot password, home, the private area and the export for a few days
* Every pilot user should use the app once, on phone and on desktop
* Expect zero lines. A line with `blocked-uri` of `eval`, `inline` or a host is a blocker: fix it or write the reason
* Check that the Turnstile widget completes with the real site key in a Preview deployment with `CSP_ENFORCE=true`
* Then set `CSP_ENFORCE=true` in Production and watch the logs. To go back, remove the variable and redeploy
* If a page breaks, the risk is a blank or half styled page for the person using it. That is why the report only period comes first

## Pending for the owner

* Do the log review above, then decide the switch. Issue 42 keeps its blocking mode criterion open until then
* Log the result in the Notion page "Boletin de ciberseguridad"
