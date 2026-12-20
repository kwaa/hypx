---
layout: home
hero:
  name: Hypersonic
  text: |
    Lightweight
    TypeScript
    Building blocks
  actions:
    - theme: brand
      text: Signal
      link: /signal/
    - theme: alt
      text: Server
      link: /server/
    - theme: alt
      text: GitHub
      link: https://github.com/kwaa/hypx
features:
  - title: '@hypx/signal'
    details: A fast, conformant TC39 Signals polyfill built on alien-signals (~2.2 KB gzip) with State, Computed, and subtle Watcher APIs.
    link: /signal/
  - title: '@hypx/server'
    details: Composable Web Standards HTTP router (~4.2 KB gzip) with typed extractors, Standard Schema validation, and Bun & Node adapters.
    link: /server/
  - title: Tiny footprints
    details: Every package is a few KB gzipped. @hypx/signal builds on alien-signals and @hypx/server bundles cors-edge for CORS; both dependencies are inlined into the published builds.
  - title: Web Standards first
    details: Built directly on Request, Response, and modern ESNext primitives across Bun, Node.js, and browsers.
---
