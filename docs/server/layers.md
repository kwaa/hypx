# Preset layers

`@hypx/server` ships tiny, Web Standards middleware as subpath exports so you only bundle what you use. The CORS layer bundles cors-edge inline.

## `layer()` vs `routeLayer()`

- `router.layer(mw)` wraps every request handled by the router, including `fallback` (404) and unmatched `OPTIONS` preflight requests. Use it for `cors`, `logger`, `requestId`, `compress`, `timeout`, `secureHeaders`, and `etag`.
- `router.routeLayer(mw)` wraps matched routes only. Use it for `bearerAuth`, `basicAuth`, or `bodyLimit` so 404 responses bypass route-level checks.

## CORS (`@hypx/server/cors`)

Powered by `cors-edge`. Handles `OPTIONS` preflight requests and applies CORS headers.

```ts
import { json, router } from '@hypx/server'
import { cors } from '@hypx/server/cors'

const app = router()
  .get('/api/ping', () => json({ ok: true }))
  .layer(cors({ origin: 'https://example.com' }))

const res = await app.fetch(new Request('http://localhost/api/ping', {
  headers: { origin: 'https://example.com' },
}))
console.log(res.headers.get('access-control-allow-origin'))
```

## Compression (`@hypx/server/compress`)

Compresses responses with the standard `CompressionStream` (`gzip` or `deflate`) based on `Accept-Encoding`.

```ts
import { router, text } from '@hypx/server'
import { compress } from '@hypx/server/compress'

const app = router()
  .get('/data', () => text('hello '.repeat(300)))
  .layer(compress({ threshold: 1024 }))

const res = await app.fetch(new Request('http://localhost/data', {
  headers: { 'accept-encoding': 'gzip' },
}))
console.log(res.headers.get('content-encoding'))
```

## Authentication (`@hypx/server/auth`)

Provides `bearerAuth()` and `basicAuth()` with constant-time comparison and typed request extensions (`authTokenKey`, `authUserKey`). Pass a layer as a variadic argument to a verb method to scope it to a single route, as below. Denials return `401` with a JSON `{ error: 'Unauthorized' }` body.

```ts
import { getExtension, json, router } from '@hypx/server'
import { authTokenKey, bearerAuth } from '@hypx/server/auth'

const app = router()
  .get('/me', bearerAuth({ realm: 'api', token: 'secret' }), req => json({
    token: getExtension(req, authTokenKey)
  }))

const res = await app.fetch(new Request('http://localhost/me', {
  headers: { authorization: 'Bearer secret' },
}))
console.log(await res.json())
```

## Logger, Request ID & Timeout

```ts
import { getExtension, router, text } from '@hypx/server'
import { logger } from '@hypx/server/logger'
import { requestId, requestIdKey } from '@hypx/server/request-id'
import { timeout } from '@hypx/server/timeout'

const app = router()
  .get('/hello', req => text(getExtension(req, requestIdKey) ?? ''))
  .layer(timeout(5000))
  .layer(requestId())
  .layer(logger())

const res = await app.fetch(new Request('http://localhost/hello'))
console.log(res.headers.get('x-request-id'))
```

## Body Limit, Security Headers & ETag

- `@hypx/server/body-limit`: `bodyLimit({ maxSize })` enforces both `Content-Length` and streamed body size, returning `413 Payload Too Large`.
- `@hypx/server/secure-headers`: `secureHeaders(options?)` adds `x-content-type-options`, `x-frame-options`, `referrer-policy`, `cross-origin-opener-policy`, `strict-transport-security`, and optional `content-security-policy`.
- `@hypx/server/etag`: `etag({ weak? })` computes a SHA-256 ETag and responds with `304 Not Modified` on matching `If-None-Match`.
