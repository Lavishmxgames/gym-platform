# ADR 0042: Registro de borrados para restauraciones, qué conservamos tras un borrado

English: [0042-erasure-log-for-restores.md](0042-erasure-log-for-restores.md)

* Estado: propuesto. Falta que la persona dueña lo acepte. Los puntos marcados LEGAL esperan a la revisión legal (issues 21 y 70)

## Resumen

* Tras restaurar una copia hay que volver a borrar las cuentas borradas después de ella, y hoy la lista se escribe a mano

## Decisión

* La tabla `erasure_tombstones` guarda solo `user_id` y `erased_at`, la escribe solo `erase_my_account()` y la leen las administradoras del servicio. Se purga a mano a los 180 días más o menos (regla única en `docs/backups.md`). Una copia en `erasures.log` junto a las copias, fuera de la base de datos, sobrevive a la restauración. La base legal, el plazo y el texto del aviso quedan pendientes de la revisión legal
