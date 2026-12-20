<div align="center">

# hypx

Hypersonic, lightweight TypeScript building blocks.

[Documentation](https://hypx.writable.stream) · [Source docs](docs/index.md)

</div>

- **Tiny**: every package is a few kilobytes gzipped.
- **Fast**: tuned for V8 and JavaScriptCore hot paths without framework overhead.
- **Web Standards**: pure ESM, ESNext, and standard `Request` / `Response` APIs.
- **Type-safe**: end-to-end TypeScript inference out of the box.

## Packages

| Package | Description | Size (gzip) |
| --- | --- | ---: |
| [`@hypx/signal`](docs/signal/index.md) | TC39 Signals polyfill built on alien-signals: fast and conformant | ~2.2 KB |
| [`@hypx/server`](docs/server/index.md) | Composable Web Standards HTTP server with Bun and Node adapters | ~4.2 KB |

## Quickstart

```sh
pnpm add @hypx/server @hypx/signal
```

```ts
import { router, text } from '@hypx/server'
import { serve } from '@hypx/server/bun' // or '@hypx/server/node' on Node.js

const app = router().get('/', () => text('Hi'))

serve(app, { port: 3000 })
```

```sh
bun run app.ts   # Bun, or tsx app.ts on Node.js
```

## License

[MIT](LICENSE.md)
