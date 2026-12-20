# Preset layers

`@hypx/server` ships tiny, Web Standards middleware as subpath exports so you only bundle what you use. The CORS layer bundles cors-edge inline.

## `layer()` vs `routeLayer()`

- `router.layer(mw)` wraps every request handled by the router, including `fallback` (404) and unmatched `OPTIONS` preflight requests. Use it for `cors`, `logger`, `requestId`, `compress`, `timeout`, `secureHeaders`, and `etag`.
- `router.routeLayer(mw)` wraps matched routes only. Use it for `bearerAuth`, `basicAuth`, or `bodyLimit` so 404 responses bypass route-level checks.

## CORS (`@hypx/server/cors`)

Powered by `cors-edge`. Handles `OPTIONS` preflight requests and applies CORS headers. Defaults: `origin: '*'`, preflight `allowMethods: ['PUT', 'DELETE', 'PATCH']`, `credentials: false`. Options also include `allowHeaders`, `exposeHeaders`, `maxAge`, and a function `origin`.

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

Compresses responses with the standard `CompressionStream` (`gzip` or `deflate`) based on `Accept-Encoding`. `compress({ threshold?, encoding? })`: `encoding` forces `gzip`/`deflate` instead of negotiating. `threshold` (default `1024`) skips bodies smaller than that many bytes, but only when the response carries a `Content-Length`; responses without one are always compressed, since checking their size would require buffering the whole body. Already-encoded responses, `HEAD`, `204`/`304`, and `text/event-stream` are never compressed.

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

For Basic auth, pass `username`/`password` for a constant-time comparison, or a `verify(username, password, req)` callback for custom logic. The authenticated username is stored under `authUserKey`. Denials carry a `WWW-Authenticate: Basic` header (plus a `realm` when you pass one).

```ts
import { getExtension, json, router } from '@hypx/server'
import { authUserKey, basicAuth } from '@hypx/server/auth'

const app = router()
  .get('/me', basicAuth({ password: 'secret', username: 'admin' }), req => json({
    user: getExtension(req, authUserKey)
  }))

const res = await app.fetch(new Request('http://localhost/me', {
  headers: { authorization: 'Basic YWRtaW46c2VjcmV0' }, // admin:secret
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

More on those three layers:

- `logger()` writes one line per request (`GET /hello 200 0.41ms`) to the console. Pass a custom sink, `logger(entry => …)`, to receive a `{ method, path, status, durationMs }` entry instead.
- `requestId({ generator?, headerName? })` (header defaults to `x-request-id`) stores the id under `requestIdKey` and sets it on the response. An incoming request header with the same name is reused as-is; only when it is missing is `generator` (default `crypto.randomUUID()`) called.
- `timeout(ms, onTimeout?)` answers `504 Gateway Timeout` when the handler has not finished within `ms`. Pass `onTimeout(req)` to customize the response.

## Body Limit, Security Headers & ETag

- `@hypx/server/body-limit`: `bodyLimit({ maxSize, onLimit? })` enforces both `Content-Length` and streamed body size, returning `413 Payload Too Large`. Pass `onLimit(req)` to customize the response.
- `@hypx/server/secure-headers`: `secureHeaders(options?)` adds `x-content-type-options`, `x-frame-options`, `referrer-policy`, `cross-origin-opener-policy`, and `strict-transport-security`. Override any of them (or turn one off with `false`) with the camelCase option of the same name (`xFrameOptions`, `referrerPolicy`, `crossOriginOpenerPolicy`, `strictTransportSecurity`, `xContentTypeOptions`), and set `contentSecurityPolicy` to a string to add a `content-security-policy` header. Headers already set on the response are left alone.
- `@hypx/server/etag`: `etag({ weak? })` computes a SHA-256 ETag for `GET`/`HEAD` `200` responses and responds with `304 Not Modified` on matching `If-None-Match`. Pass `weak: true` for a `W/` prefix.
