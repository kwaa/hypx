# @hypx/server

A fetch native router built on the Web Standards `Request` and `Response` types.

## Install

```sh
pnpm add @hypx/server
```

## Usage

```ts
import { json, router } from '@hypx/server'

const app = router()
  .get('/', () => json({ hello: 'world' }))

const response = await app.fetch(new Request('http://localhost/'))
```

Serve it over HTTP with `serve(app, { port: 3000 })` from `@hypx/server/bun` (Bun) or `@hypx/server/node` (Node.js), or pass `app.fetch` to any fetch-based runtime.

## Documentation

See the [`@hypx/server` guide](https://hypx.writable.stream/server/) for routing, request data and validation, composition, response helpers, the Bun and Node adapters, and benchmarks.

## License

MIT
