# ADR 0025: Zonas horarias del perfil validadas en la base y una sola función para la ventana del check-in

English: [0025-profile-time-zones-and-check-in-window-in-the-database.md](0025-profile-time-zones-and-check-in-window-in-the-database.md)

* Estado: aceptado, fusionado el 2026-11-14 (PR #197). Enmienda el ADR 0013

## Resumen

* `profiles.timezone` era texto libre y la ventana del check-in repetía la consulta de zonas en varios sitios

## Decisión

* Un disparador exige un nombre IANA y lo guarda con su capitalización canónica. Tres funciones en el esquema `app` (`canonical_time_zone`, `profile_today`, `in_check_in_window`) definen el día. Se elimina `save_check_in` de seis argumentos
