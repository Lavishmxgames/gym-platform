# ADR 0003: Pin next-intl to 4.4.x

* Status: accepted
* Date: 2026-11-04

## Resumen

* Se fija next-intl en 4.4.x porque las versiones 4.5 y posteriores cargan @swc/core al leer la configuracion de Next, y ese binario nativo queda bloqueado por la politica de control de aplicaciones de Windows

## Context

* The main development machine runs Windows with an Application Control policy that blocks unsigned native addons
* next-intl 4.5 and later depend on `@swc/core`, loaded when `next.config` is read, with no fallback
* Next.js itself falls back to WASM, so it keeps working
* next-intl 4.4.0 declares support for Next.js 16 and has no native dependency

## Options

* Latest next-intl: newest features, but the app cannot build on the main machine
* Pin to 4.4.x: full i18n routing, works everywhere, misses newer features such as message extraction
* Another i18n library: more migration work for no clear gain

## Decision

* Pin `next-intl` to `4.4.0` and review it every quarter or when a feature is needed
* Keep install scripts denied by default in pnpm

## Consequences

* Easier: builds work on Windows, Linux and macOS
* Harder: newer next-intl features are unavailable
* Reverse if: next-intl drops the hard `@swc/core` dependency, or the Windows policy changes
