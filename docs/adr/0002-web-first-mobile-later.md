# ADR 0002: Web first, mobile later

Español: [0002-web-first-mobile-later.es.md](0002-web-first-mobile-later.es.md)

* Status: accepted, merged on 2026-11-03 (PR #12)
* Date: 2026-11-03

## Resumen

* La web va primero. La app movil llega despues porque Apple Health y Health Connect solo se leen desde apps nativas

## Context

* Pilot users are five people, any device
* HealthKit and Health Connect have no web API, they require a native app
* Google Fit REST API is deprecated

## Options

* Native or Expo app first: unlocks health data early, but needs developer accounts and slows the first feedback loop
* Web first, then Expo: fastest feedback, works on Windows, Linux, macOS and mobile browsers

## Decision

* Build the web app first, design the API and data model so a mobile client can be added in phase 5
* Expo with React Native for mobile, built in the cloud with EAS so a Mac is not required

## Consequences

* Easier: quick pilot with no store accounts
* Harder: health data integration waits until phase 5
* Reverse if: health integration becomes the main reason users adopt the product
