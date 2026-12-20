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

## Documentation

See the [`@hypx/server` guide](../../docs/http/index.md) for routing, request data and validation, composition, response helpers, the Bun and Node adapters, and benchmarks.

## License

MIT
