# ADR 0039: Los buckets de almacenamiento son privados por defecto

English: [0039-storage-buckets-private-by-default.md](0039-storage-buckets-private-by-default.md)

* Estado: propuesto

## Resumen

* Hoy el proyecto no guarda archivos. Si llegan fotos o PDF, serían datos personales y de salud

## Decisión

* Mientras la app no guarde archivos, `db:audit` falla también con cualquier política de `storage.objects`. El primer bucket cambia esa comprobación junto con sus políticas y pruebas
* Ningún bucket se crea público sin un ADR. Un bucket con datos personales siempre es privado, con políticas por persona en `storage.objects` y enlaces firmados de corta duración. Una prueba revisa las migraciones y falla ante un bucket público sin ADR citado. Sigue propuesto hasta que el propietario revise el listado del panel, y si aparece un `supabase/config.toml` con buckets, la prueba debe revisarlo también
