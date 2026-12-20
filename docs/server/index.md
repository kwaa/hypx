# @hypx/server

`@hypx/server` is a router for the Web Standards `Request` and `Response` types. You build a router, add routes, and call `fetch` with a `Request`. The router returns a `Response` or a promise for one.

## Install

```sh
pnpm add @hypx/server
```

Validation accepts any Standard Schema v1 library (such as Zod, Valibot, or ArkType). `@standard-schema/spec` types are bundled in `@hypx/server` and declared as an optional peer dependency, so no extra install is required. See [Handlers and request data](/server/extractors) for schemas.

Requires Bun, or Node.js >= 22 for the Node adapter, in an ESM project (`"type": "module"`). The Node adapter's types need `@types/node`.

## Run it

Save the example below as `app.ts` and execute it:

```sh
bun run app.ts   # Bun
# or: tsx app.ts  # Node.js
```

For the Node adapter, import `serve` from `@hypx/server/node` instead of calling `fetch` yourself; see [Runtime adapters](/server/adapters). Then visit `http://localhost:3000/`.

## Create a router

Create a router with `router()`. Add a route with `get()` or `post()`. The handler can return a string, a `Response`, or a response helper such as `text()` or `json()`. Plain values are converted for you: objects, arrays, numbers, and booleans become JSON, `URLSearchParams`/`Blob`/`FormData`/typed arrays/buffers pass through with matching content types, and `null`/`undefined` become an empty 200. See [Responses](/server/responses) for the helpers.

```ts
import { json, router, text } from '@hypx/server'

const app = router()
  .get('/', () => text('Hi'))
  .get('/health', () => json({ ok: true }))

const response = await app.fetch(new Request('http://localhost/health'))
console.log(response.status)
```

A handler with one parameter receives the `Request`. A handler with two parameters also receives a context with `params`, `req`, and `state`. For tests, `app.request('/path', init)` builds the `Request` against `http://localhost` and calls `fetch` for you. Use `onError()` to handle errors thrown by handlers and layers; any thrown `Rejection` (including schema failures) returns its response directly and bypasses `onError`.

```ts
import { router, text } from '@hypx/server'

const app = router()
  .get('/users/:id', (req, ctx) => text(`${req.method} ${ctx.params.id}`))

const response = await app.fetch(new Request('http://localhost/users/42'))
console.log(await response.text())
```

## Route paths

A path segment that starts with `:` captures one segment. A segment that starts with `*` captures the rest of the path. You can also write `{name}` and `{*name}`. Captured values are percent-decoded (`%20` becomes a space, `%2F` becomes `/`); malformed escapes are left as-is, and `+` stays a literal plus in paths. Paths match exactly: no trailing-slash normalization and case-sensitive, so `/a/` does not match `/a`. Register each method directly on the router: `.get`, `.post`, `.put`, `.patch`, `.delete`, `.head`, `.options`, and `.all(path, …)` for every method:

```ts
import { router, text } from '@hypx/server'

const item = (_req: Request, ctx: { params: { id: string } }) => text(ctx.params.id)

const app = router()
  .get('/items/:id', item)
  .post('/items/:id', item)
  .delete('/items/:id', item)

const response = await app.fetch(new Request('http://localhost/items/7', { method: 'POST' }))
console.log(await response.text())
```

## Compose routers

Use `nest()` to mount a subrouter under a prefix. Use `merge()` to combine two routers at the same paths. Use `fallback()` (alias `notFound()`) for requests that match no route. When the path matches under another method, the router answers `405` with an `Allow` header instead, even when a custom fallback is set; override that response with `methodNotAllowed()`. The router fills in `Allow` from the matched methods when your handler does not set it. GET routes also answer `HEAD` automatically (body stripped), and `Allow` includes `HEAD` for them. `merge()` carries a subrouter's `methodNotAllowed` handler over; `nest()` applies it only under its prefix.

Bind application state with `withState()`. Type the state with `router<AppState>()`. Read it as `ctx.state` in a two-argument handler, or with `state<AppState>(req)` in a one-argument handler. Call `withState()` once, before or after registering handlers.

```ts
import { json, router } from '@hypx/server'

interface AppState {
  prefix: string
}

const items = router<AppState>()
  .get('/:id', (_req, ctx) => json({ item: `${ctx.state.prefix}:${ctx.params.id}` }))
const extra = router<AppState>().get('/ping', () => 'pong')

const app = router<AppState>()
  .nest('/items', items)
  .merge(extra)
  .fallback(() => json({ error: 'custom 404' }, { status: 404 }))
  .withState({ prefix: 'sku' })

const itemResponse = await app.fetch(new Request('http://localhost/items/7'))
console.log(await itemResponse.json())

const missResponse = await app.fetch(new Request('http://localhost/unknown'))
console.log(missResponse.status)
```

## Add a layer

Call `layer()` with middleware that takes a `Request` and a `next` function. Call `next(request)` to continue to the handler. The middleware you add last runs first on the way in. To scope a layer to a single route, pass it as a variadic argument before the handler instead: `.post('/tasks', bearerAuth({ token }), handler)` (see [Preset layers](/server/layers)).

```ts
import { router, text } from '@hypx/server'

const app = router()
  .get('/layered', () => text('done'))
  .layer(async (request, next) => {
    const response = await next(request)
    response.headers.set('x-layer', 'inner')
    return response
  })
  .layer(async (request, next) => {
    const response = await next(request)
    response.headers.set('x-outer', 'yes')
    return response
  })

const response = await app.fetch(new Request('http://localhost/layered'))
console.log(await response.text())
console.log(response.headers.get('x-layer'))
```
