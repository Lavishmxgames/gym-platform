# ADR 0049: Verified TLS for every database connection

Español: [0049-verified-tls-for-every-connection.es.md](0049-verified-tls-for-every-connection.es.md)

* Status: accepted
* Date: 2026-12-27
* Issue: 47. Related: [security.md](../security.md), [backups.md](../backups.md)

## Context

* Migrations, audit scripts, end to end scripts and backups open a PostgreSQL connection from a laptop, over any network
* Supabase signs its database certificates with its own root, which no system trust store holds
* Encryption without checking the certificate does not stop someone in the middle
* The `url` form of drizzle-kit does not take TLS options

## Options

* Keep the public root certificate of Supabase in the repository, with its fingerprint pinned in a test
* Ask each person to download it and set a variable: one more manual step, and easy to skip

## Decision

* The root `Supabase Root 2021 CA` lives in `packages/db/certs/supabase-prod-ca-2021.crt`
* Its SHA-256 fingerprint was the same in the file Supabase publishes for download and in the chain served by the pooler on 2026-12-27
* Every connection to a hosted database verifies the chain against it and checks the host name. libpq uses `verify-full`
* The code for this is `packages/db/scripts/tls.mjs`. Only a database on the same machine connects without TLS
* The web app talks to Supabase over `https`, and refuses any other address except on this machine

## Consequences

* A connection to a server that cannot prove who it is fails, also for migrations
* The root ends on 2031-04-26. If Supabase changes it earlier, connections fail until the file and the pinned fingerprint are replaced
* A hosted database that is not Supabase needs its own root
* This is the client side. Refusing plain connections on the server is a setting of the Supabase dashboard
