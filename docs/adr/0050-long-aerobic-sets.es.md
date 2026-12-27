# ADR 0050: Series aeróbicas largas, distancia y tiempo

English: [0050-long-aerobic-sets.md](0050-long-aerobic-sets.md)

* Estado: aceptado por la persona dueña el 2026-12-27
* Resumen: una serie en metros puede guardar además el tiempo, para registrar carreras y salidas en bici largas
* Decisión: se agrega `set_logs.duration_seconds`. Lo realizado llega a 86400 segundos o 500000 metros, lo prescrito a 28800 segundos o 30000 metros, sin cambiar ningún permiso
