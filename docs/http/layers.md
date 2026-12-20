# Preset layers

`@hypx/http` ships tiny, Web Standards middleware as subpath exports so you only bundle what you use. The CORS layer bundles cors-edge inline.

## `layer()` vs `routeLayer()`

- `router.layer(mw)` wraps every request handled by the router, including `fallback` (404) and unmatched `OPTIONS` preflight requests. Use it for `cors`, `logger`, `requestId`, `compress`, `timeout`, `secureHeaders`, and `etag`.
- `router.routeLayer(mw)` wraps matched routes only. Use it for `bearerAuth`, `basicAuth`, or `bodyLimit` so 404 responses bypass route-level checks.

## CORS (`@hypx/http/cors`)

Powered by `cors-edge`. Handles `OPTIONS` preflight requests and applies CORS headers.

```ts
import { json, router } from '@hypx/http'
import { cors } from '@hypx/http/cors'

const app = router()
  .get('/api/ping', () => json({ ok: true }))
  .layer(cors({ origin: 'https://example.com' }))

const res = await app.fetch(new Request('http://localhost/api/ping', {
  headers: { origin: 'https://example.com' },
}))
console.log(res.headers.get('access-control-allow-origin'))
```

## Compression (`@hypx/http/compress`)

Compresses responses with the standard `CompressionStream` (`gzip` or `deflate`) based on `Accept-Encoding`.

```ts
import { router, text } from '@hypx/http'
import { compress } from '@hypx/http/compress'

const app = router()
  .get('/data', () => text('hello '.repeat(300)))
  .layer(compress({ threshold: 1024 }))

const res = await app.fetch(new Request('http://localhost/data', {
  headers: { 'accept-encoding': 'gzip' },
}))
console.log(res.headers.get('content-encoding'))
```

## Authentication (`@hypx/http/auth`)

Provides `bearerAuth()` and `basicAuth()` with constant-time comparison and typed request extensions (`authTokenKey`, `authUserKey`).

```ts
import { extension, handler, json, router } from '@hypx/http'
import { authTokenKey, bearerAuth } from '@hypx/http/auth'

const app = router()
  .get('/me', handler([
    extension(authTokenKey),
  ], ([token]) => json({ token })))
  .routeLayer(bearerAuth({ realm: 'api', token: 'secret' }))

const res = await app.fetch(new Request('http://localhost/me', {
  headers: { authorization: 'Bearer secret' },
}))
console.log(await res.json())
```

## Logger, Request ID & Timeout

```ts
import { extension, handler, router, text } from '@hypx/http'
import { logger } from '@hypx/http/logger'
import { requestId, requestIdKey } from '@hypx/http/request-id'
import { timeout } from '@hypx/http/timeout'

const app = router()
  .get('/hello', handler([
    extension(requestIdKey),
  ], ([id]) => text(id ?? '')))
  .layer(timeout(5000))
  .layer(requestId())
  .layer(logger())

const res = await app.fetch(new Request('http://localhost/hello'))
console.log(res.headers.get('x-request-id'))
```

## Body Limit, Security Headers & ETag

- `@hypx/http/body-limit`: `bodyLimit({ maxSize })` enforces both `Content-Length` and streamed body size, returning `413 Payload Too Large`.
- `@hypx/http/secure-headers`: `secureHeaders(options?)` adds `x-content-type-options`, `x-frame-options`, `referrer-policy`, `cross-origin-opener-policy`, `strict-transport-security`, and optional `content-security-policy`.
- `@hypx/http/etag`: `etag({ weak? })` computes a SHA-256 ETag and responds with `304 Not Modified` on matching `If-None-Match`.
