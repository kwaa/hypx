# @hypx/http

`@hypx/http` is a router for the Web Standards `Request` and `Response` types. You build a router, add routes, and call `fetch` with a `Request`. The router returns a `Response` or a promise for one.

## Install

```sh
pnpm add @hypx/http
```

Validation accepts any Standard Schema v1 library (such as Zod, Valibot, or ArkType). `@standard-schema/spec` types are bundled in `@hypx/http` and declared as an optional peer dependency, so no extra install is required. See [Extractors and validation](/http/extractors) for schemas.

## Create a router

Create a router with `router()`. Add a route with a method helper such as `get()` or `post()`. The handler can return a string, a `Response`, or a response helper such as `text()` or `json()`. See [Responses](/http/responses) for the helpers.

```ts
import { json, router, text } from '@hypx/http'

const app = router()
  .get('/', () => text('Hi'))
  .get('/health', () => json({ ok: true }))

const response = await app.fetch(new Request('http://localhost/health'))
console.log(response.status)
```

A handler with one parameter receives the `Request`. A handler with two parameters also receives a context with `params`, `req`, and `state`.

```ts
import { router, text } from '@hypx/http'

const app = router()
  .get('/users/:id', (req, ctx) => text(`${req.method} ${ctx.params.id}`))

const response = await app.fetch(new Request('http://localhost/users/42'))
console.log(await response.text())
```

## Route paths and method routers

A path segment that starts with `:` captures one segment. A segment that starts with `*` captures the rest of the path. You can also write `{name}` and `{*name}`.

Use `route()` with a method router when one path needs several methods. The method helpers `get`, `post`, `put`, `del`, `patch`, `head`, `options`, and `all` each start a method router. Chain more helpers to add methods to the same path. Note that `delete` is exported as `del`.

```ts
import { get, handler, path, router, text } from '@hypx/http'

const item = handler([
  path<{ id: string }>()
], ([params]) => text(params.id))

const app = router()
  .route('/items/:id', get(item).post(item).delete(item))

const response = await app.fetch(new Request('http://localhost/items/7', { method: 'POST' }))
console.log(await response.text())
```

Start a single-method router with `del(handler)` when the route only handles delete.

```ts
import { del, handler, path, router, text } from '@hypx/http'

const removeItem = handler([
  path<{ id: string }>()
], ([params]) => text(`deleted ${params.id}`))

const app = router()
  .route('/items/:id', del(removeItem))

const response = await app.fetch(new Request('http://localhost/items/7', { method: 'DELETE' }))
console.log(await response.text())
```

## Compose routers

Use `nest()` to mount a subrouter under a prefix. Use `merge()` to combine two routers at the same paths. Use `fallback()` for requests that match no route. The default fallback returns `404` with the body `Not Found`.

Bind application state with `withState()`. Type the state with `router<AppState>()`. Read it in `handler()` with `state<AppState>()`, or as `ctx.state` in a raw handler. `withState()` returns a router whose state type is `never`, so handlers that need state must be on the router before you bind it.

```ts
import { handler, json, path, router, state } from '@hypx/http'

interface AppState {
  prefix: string
}

const getItem = handler(
  [
    path<{ id: string }>(),
    state<AppState>()
  ],
  ([params, appState]) => json({ item: `${appState.prefix}:${params.id}` }),
)

const items = router<AppState>().get('/:id', getItem)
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

Call `layer()` with middleware that takes a `Request` and a `next` function. Call `next(request)` to continue to the handler. The middleware you add last runs first on the way in.

```ts
import { router, text } from '@hypx/http'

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
