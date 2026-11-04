# Authentication

## Resumen

* Registro e inicio de sesion con correo y contrasena, con Supabase Auth y la sesion en cookies
* Quien no ha iniciado sesion es enviado a login, pero quien decide el acceso a los datos es la base de datos, no la web
* La configuracion de Supabase que hace falta esta en la seccion Supabase setup

## How it works

* `src/lib/supabase/server.ts` builds a client from the cookies of the request, every query then runs under row level security (ADR 0007)
* `src/proxy.ts` refreshes the session first and localizes second. A refresh rotates the refresh token, so the page that renders next must receive the new cookies in the same request, and a test proves it. It never authorizes, a failure is logged and does not take the site down
* `src/app/actions/auth.ts` holds the sign in, sign up and sign out server actions. Inputs are validated with `credentialsSchema` from `packages/shared`
* `src/app/auth/callback/route.ts` receives the link from the confirmation email and exchanges the one time code for a session
* `src/app/[locale]/app/page.tsx` is the private area. It identifies the person with `getClaims()`, which validates the token, and redirects to login when there is none

## Profile settings

* `src/app/[locale]/app/settings/page.tsx` shows the language, the weight and distance units, the time zone and the name. The row comes back through row level security, so only the own one
* `src/app/actions/profile.ts` saves them. The person is confirmed with `getUser()`, which asks Supabase, and not only with the claims of the token, because it is a write
* The update is filtered by the own id and sends only the five columns in `PROFILE_SETTINGS_COLUMNS`. The role and the identity are never sent, even if the form carries them
* The database lets a person update only some columns. `packages/db/src/app-contract.test.ts` fails if the app ever writes a column the policies do not allow
* Row level security hides rows that are not yours instead of failing, so an update that returns no row is reported as not saved
* A change of language moves to the same screen in the new language, because the language is part of the address

## Rules this code follows

* Sign in answers with the same message for a wrong email and a wrong password
* Sign up answers "check your email" whether or not the email already has an account
* The redirect target of the callback comes from a query string, so `safeRedirectPath` only lets paths of this site through and rejects absolute URLs, `//host`, backslashes and control characters
* Passwords have between 10 characters and 72 bytes, 72 bytes is the limit of bcrypt and it counts bytes, so a password with accents or emoji can be shorter in characters
* Session cookies are httpOnly, lax and secure in production. The app has no Supabase client in the browser, so a script injected into a page cannot read the refresh token
* The proxy matcher leaves out the whole segments `/api`, `/auth`, `/trpc`, `/_next` and `/_vercel`, the callback is not localized and sets its own cookies. Routes that only start with the same letters, like `/authors`, are still handled
* The confirmation link is built from the Origin header only when it matches the host that served the request
* The callback answers with `Cache-Control: no-store` and sends failures to login in the language of the target
* Errors are told apart: wrong data, too many requests and an unavailable service are different messages, and none of them reveals whether an email exists
* Server actions check the Origin header, which protects against cross site requests
* The secret key and the database URL are never used here

## Supabase setup

* Authentication, URL Configuration: the Site URL is the production address, Redirect URLs are the exact addresses `http://localhost:3000/**` and the production address with `/**`. Never a wildcard such as `*.vercel.app`, any site on that domain could receive authentication codes
* Authentication, Sign In / Providers, Email: keep Confirm email on and set the minimum password length to 10, the same rule the app applies
* The default email sender has a low hourly limit, enough for the pilot, use a custom sender before opening to the public
* A real production project must not list `localhost` in its Redirect URLs

## Known limits

* Anyone can send confirmation emails to any address through sign up, and can use up the hourly email quota of the project, after which real sign ups get "too many requests". The fix is a CAPTCHA in Supabase Attack Protection and a custom email sender, tracked in an issue
* Open sign ups are on. For the pilot, turn them off and invite the people from the Supabase dashboard
* `getClaims()` verifies the token locally, so a copied access token keeps working until it expires, one hour by default, even after sign out. That is acceptable for the pilot. For sensitive changes use `getUser()` and keep the token lifetime short
* A second sign up for the same address within a minute can answer "too many requests" for an unconfirmed account and succeed for a confirmed one. It leaks only whether the account is confirmed, to be checked against the real project
* The Content Security Policy is in report only mode until `CSP_ENFORCE=true` is set, so an injected script is not blocked yet, only kept from reading the cookies. See ADR 0008

## Not done yet

* Password reset and email change
* Multi factor authentication and passkeys, both exist in Supabase
* Rate limiting of our own on top of the one Supabase applies
* An end to end test of the whole flow with a real inbox, today it is covered by unit tests with the session library replaced, and by probing the running server
