# Benchmarks

## Bundle size

| Entry point | Minified | Gzip |
| --- | ---: | ---: |
| `@hypx/server` | 10.9 KB | 4.2 KB |
| `@hypx/server/bun` | 0.9 KB | 0.5 KB |
| `@hypx/server/node` | 5.7 KB | 2.2 KB |

## HTTP throughput

Measured on a single machine with `oha -c 64` against three classic endpoints (`GET /`, `GET /id/:id?name=bun`, `POST /json`): a text response, a route that reads its `:id` param and `name` query value, and a handler that parses a JSON request body. Absolute numbers vary with hardware and runtime version; the relative ordering is the signal.

### Bun

`@hypx/server/bun` compiles static and `:param` routes into Bun's native route table, while `@hypx/server` (`app.fetch`) runs directly on standard `Bun.serve`.

| Framework | `GET /` (req/s) | `GET /id/:id?name=bun` (req/s) | `POST /json` (req/s) |
| --- | ---: | ---: | ---: |
| `@hypx/server/bun` | **169,643** | **112,405** | **105,205** |
| `@hypx/server` (`fetch`) | 142,314 | 87,681 | 94,834 |
| `elysia` | 162,273 | 110,385 | 83,424 |
| `hono` | 141,214 | 100,188 | 82,958 |
| `h3` | 133,153 | 97,376 | 103,106 |

### Node.js

`@hypx/server/node` wraps `IncomingMessage` with a lazy `Request` proxy and flushes string and `Uint8Array` responses synchronously via flat `writeHead` headers.

| Framework | `GET /` (req/s) | `GET /id/:id?name=bun` (req/s) | `POST /json` (req/s) |
| --- | ---: | ---: | ---: |
| `@hypx/server/node` | **124,088** | **108,560** | **88,559** |
| `hono` (`@hono/node-server`) | 120,188 | 98,230 | 74,255 |
| `h3` | 117,942 | 96,210 | 75,351 |
| `elysia` (`@elysiajs/node`) | 94,304 | 58,042 | 53,512 |

*Numbers vary by hardware and runtime version. Reproduce with `pnpm bench:load` in `packages/server` (requires `oha` on PATH). uWebSockets.js raw (no framework) measured 247,818 / 216,272 / 179,371 req/s on the same machine for reference.*
