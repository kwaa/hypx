# Extractors and validation

## Extract values with handler()

Pass an array of extractors and a callback to `handler()`. The callback receives an array of extracted values in the same order.

```ts
import { handler, json, path, query, router } from '@hypx/http'

const getUser = handler(
  [
    path<{ id: string }>(),
    query()
  ],
  ([params, search]) => json({ id: params.id, term: search.term }),
)

const app = router().get('/users/:id', getUser)

const response = await app.fetch(new Request('http://localhost/users/7?term=hypx'))
console.log(await response.json())
```

Extractors you can pass to `handler()`:

- `path()` returns the path parameters. `path<T>()` types the result. `path(schema)` validates the parameters.
- `query()` returns every query parameter. `query('key')` returns one value, or `undefined` when the key is missing. `query<T>()` types the result. `query(schema)` validates the parsed parameters.
- `headers()` returns the request `Headers`.
- `jsonBody()` parses the JSON body. `jsonBody<T>()` types the result. `jsonBody(schema)` validates the parsed value.
- `textBody()` returns the body as a string.
- `formBody()` parses a form body. `formBody<T>()` types the result. `formBody(schema)` validates the parsed value.
- `cookie('name')` returns one cookie value from the `Cookie` header, or `undefined` when missing.
- `state<S>()` returns the application state you set with `withState()`.
- `extension(key)` returns a value stored on the request. See request extensions below.
- `req()` returns the `Request` itself.

Read a single query parameter when you do not need the rest.

```ts
import { handler, json, query, router } from '@hypx/http'

const search = handler([
  query('q')
], ([term]) => json({ term }))

const app = router().get('/search', search)

const response = await app.fetch(new Request('http://localhost/search?q=hypx'))
console.log(await response.json())
```

## Validate with a Standard Schema

Pass a schema to `path()`, `query()`, or `jsonBody()`. The schema must follow the Standard Schema spec, so any compatible validator works. The router throws a `Rejection` when validation fails.

```ts
import type { StandardSchemaV1 } from '@hypx/http'

import { handler, jsonBody, router, text } from '@hypx/http'

const bodySchema: StandardSchemaV1<unknown, { count: number }> = {
  '~standard': {
    validate: (value) => {
      const count = (value as { count?: unknown }).count
      return typeof count === 'number'
        ? {
            value: { count }
          }
        : {
            issues: [
              { message: 'count must be a number' }
            ]
          }
    },
    vendor: 'docs',
    version: 1,
  },
}

const double = handler([
  jsonBody(bodySchema)
], ([body]) => text(String(body.count * 2)))

const app = router().post('/double', double)

const response = await app.fetch(new Request('http://localhost/double', {
  body: JSON.stringify({ count: 21 }),
  method: 'POST',
}))
console.log(await response.text())
```

Invalid input gives these responses.

- Invalid path parameters: `400`.
- Invalid query parameters: `400`.
- A body that is not valid JSON: `400` with the message `Invalid JSON body`.
- A JSON body that fails schema validation: `422`.

The error body is JSON. It contains an `error` message and, when a schema reported issues, an `issues` array.

## Throw a Rejection

Throw a `Rejection` in a handler or an extractor to stop the request yourself. The router turns a thrown `Rejection` into a JSON response with the status and message you pass. Other errors pass through to the caller of `fetch`.

```ts
import { Rejection, router, text } from '@hypx/http'

const app = router()
  .get('/fail', () => {
    throw new Rejection(418, 'teapot')
  })
  .get('/ok', () => text('ok'))

const response = await app.fetch(new Request('http://localhost/fail'))
console.log(response.status)
console.log(await response.json())
```

## Application state

Type the state with `router<AppState>()`. Read it in `handler()` with `state<AppState>()`, or as `ctx.state` in a raw handler. Call `withState()` with the value to bind it, before or after registering handlers.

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

const app = router<AppState>()
  .get('/items/:id', getItem)
  .withState({ prefix: 'sku' })

const response = await app.fetch(new Request('http://localhost/items/7'))
console.log(await response.json())
```

## Request extensions

Create a key with `createExtension<T>()`. Store a value on a request with `setExtension()`. Read it in `handler()` with `extension(key)`, or anywhere with `getExtension()`.

```ts
import { createExtension, extension, handler, json, router, setExtension } from '@hypx/http'

const userKey = createExtension<{ role: string }>('user')

const currentUser = handler([
  extension(userKey)
], ([user]) => json({ role: user?.role }))

const app = router()
  .get('/me', currentUser)
  .layer(async (request, next) => {
    setExtension(request, userKey, { role: 'admin' })
    return next(request)
  })

const response = await app.fetch(new Request('http://localhost/me'))
console.log(await response.json())
```
