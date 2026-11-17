# ADR 0019: Avatar menu in the top bar and one My account page

Español: [0019-account-menu-and-one-account-page.es.md](0019-account-menu-and-one-account-page.es.md)

* Status: accepted, merged on 2026-11-09 (PR #159). The repo does not show whether the owner reviewed the look on a real browser
* Date: 2026-11-09

## Resumen

* Mi cuenta sale de la barra lateral y de la barra inferior. Pasa a un menu de avatar en una barra superior nueva: Mi cuenta, Ajustes, Idioma y Cerrar sesion. La navegacion queda con cuatro entradas: Hoy, Rutinas, Progreso y Check-in
* El menu es un patron de divulgacion (`details` y `summary`), no un `role="menu"`. Funciona sin JavaScript. Un componente de cliente pequeno agrega Escape (cierra y devuelve el foco), cerrar al tocar fuera, cerrar al salir el foco y cerrar al cambiar de pagina. Cerrar sesion es un formulario con la accion existente, nunca un enlace
* `/app/settings` y `/app/account` son ahora una sola pantalla: `/app/account`. Ajustes vive en la tarjeta Preferencias (ancla `#settings`). La ruta vieja redirige y conserva solo la marca `saved=1`
* La pagina es blanca solo en esa ruta: la columna del contenido y la barra superior usan un token nuevo, `paper` (`#FFFFFF`). La barra lateral y la barra inferior siguen azul marino. El token tiene sus pares de contraste en `design-tokens.test.ts`
* Un solo boton relleno: Guardar cambios, para Perfil y Preferencias juntos. Contrasena, correo, exportar y borrar usan botones con borde. Borrar vive en una zona aparte con borde punteado
* No hay migracion ni cambios de base de datos. Las acciones, validaciones y reglas de seguridad de contrasena, correo, exportar (ADR 0011), borrar, consentimiento (ADR 0012) y ocultar el peso (ADR 0017) no cambian

## Context

* Issue 136, proposal E of the owner: the boards CuentaE, CuentaMovilE, MenuCuentaE and NavegacionE
* Owner decisions: the account entry moves to an avatar menu in the top bar, the page is white (option A: only the content column and the top bar), and account and settings are one screen
* ADR 0014 sets the page anatomy, the one filled button rule and the copy rule (the word is rutina)

## Decision

* Top bar: navy and 60 px on a phone (brand on the left, avatar with a chevron on the right, no name), light and 68 px from 1024 px (the current section on the left, the avatar with the name on the right). The shell reads the display name and the email only to draw the avatar, and authorizes nothing. A failed read shows a person icon
* Menu rows are 48 px, the two language links and Sign out are at least 44 px. The language links go to the same path in the other language with the locale aware `Link`, so they work without script. The current language has a check and `aria-current`, My account has `aria-current="page"` and a check: never colour alone
* White: the token `paper` is used for the account column, the cards, the top bar on that route and the menu panel. The column sets `data-surface`, and the top bar follows with a group variant. Ink, gray, royal, navy, danger and success on paper are in the contrast table of the test
* Security keeps the password and the email forms inside closed `details`, so the card stays short. A link `#change-email` opens the right one: the browser jumps to it and a small client component opens it when the browser does not
* The weight setting keeps its name and meaning, `hideWeight` on means the weight is hidden, label "No mostrar mi peso", drawn as a switch with a check in the knob
* Not built because the product does not have them: sign out on every device and the coach status line. Who can see your data is plain text that follows the privacy notice

## Consequences

* Easier: one place for account and settings, a navigation of four entries, language and sign out reachable from any page of the area
* Harder: the layout of `/app` now makes one read of the profile for the name of the avatar
* Open: the old `LocaleSwitcher` stays for the public pages that use another layout
* Open: coach status waits for its feature. Sign out on every device was built in issue 196, see ADR 0032

## Summary

* My account leaves the sidebar and the bottom bar and becomes an avatar menu in a new top bar. Navigation has four entries
* The menu is a `details` disclosure that works without JavaScript, with a small client part for Escape, outside tap, focus leaving and navigation. Sign out is a form with the existing action
* `/app/settings` merges into `/app/account` and redirects. The page is white on that route only, through the new token `paper`, with contrast pairs in the test
* One filled button, Save changes. No migration, no change in the security rules of the existing actions
