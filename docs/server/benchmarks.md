# Benchmarks

## Bundle size

| Entry point | Minified | Gzip |
| --- | ---: | ---: |
| `@hypx/server` | 9.4 KB | 3.5 KB |
| `@hypx/server/bun` | 0.9 KB | 0.5 KB |
| `@hypx/server/node` | 5.6 KB | 2.2 KB |

## HTTP throughput

Measured on a single machine with `oha -c 64` against three classic endpoints (`GET /`, `GET /id/:id?name=bun`, `POST /json`).

### Bun

`@hypx/server/bun` compiles static and `:param` routes into Bun's native route table, while `@hypx/server` (`app.fetch`) runs directly on standard `Bun.serve`.

| Framework | `GET /` (req/s) | `GET /id/:id?name=bun` (req/s) | `POST /json` (req/s) |
| --- | ---: | ---: | ---: |
| `@hypx/server/bun` | **272,361** | 100,839 | 49,842 |
| `@hypx/server` (`fetch`) | 128,174 | **102,229** | **93,758** |
| `hono` | 130,099 | 89,406 | 48,308 |
| `elysia` | 122,056 | 84,704 | 66,271 |
| `h3` | 105,667 | 71,721 | 71,176 |

### Node.js

`@hypx/server/node` wraps `IncomingMessage` with a lazy `Request` proxy and flushes string and `Uint8Array` responses synchronously via flat `writeHead` headers.

| Framework | `GET /` (req/s) | `GET /id/:id?name=bun` (req/s) | `POST /json` (req/s) |
| --- | ---: | ---: | ---: |
| `@hypx/server/node` | **130,408** | **110,224** | **78,010** |
| `hono` (`@hono/node-server`) | 108,735 | 101,807 | 70,442 |
| `h3` | 112,654 | 90,145 | 61,627 |

*Numbers vary by hardware and runtime version.*
