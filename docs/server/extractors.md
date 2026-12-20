# Handlers and request data

A handler is a plain function from `Request` to a response. Handlers that need routing data take a second argument, a context with the route `params` and bound app `state`. Everything else is read from the request with free functions:

```ts
import { json, query, router } from '@hypx/server'

const app = router()
  .get('/users/:id', (req, ctx) => json({
    id: ctx.params.id,
    term: query(req, 'term')
  }))

const response = await app.fetch(new Request('http://localhost/users/7?term=hypx'))
console.log(await response.json())
```

Access request data with these helpers:

- `param(req, 'id')` reads a route parameter by name, or `undefined` when the route has no such parameter.
- `query(req)` returns every query parameter as a record. `query(req, 'key')` returns one value (the first occurrence), or `undefined` when the key is missing. When a key repeats (`?a=1&a=2`), the record form keeps the *last* value (`{ a: '2' }`) while the single-key form returns the *first* (`'1'`): repeated keys lose data in the record form. In query strings `+` decodes to a space (unlike paths, where it stays a literal plus).
- `jsonBody(req)` parses the JSON body. `jsonBody<T>(req)` types the result (an unchecked cast, no runtime check; prefer `jsonBody(req, schema)` for untrusted input). `jsonBody(req, schema)` validates the parsed value.
- `textBody(req)` returns the body as a string.
- `formBody(req)` parses a form body (`application/x-www-form-urlencoded` and `multipart/form-data` both work). A malformed form body throws a `Rejection` with status `400` (`Invalid form body`), like `jsonBody`. `formBody<T>(req)` types the result (an unchecked cast; prefer `formBody(req, schema)` for untrusted input). `formBody(req, schema)` validates the parsed value.
- `cookie(req, 'name')` returns one cookie value from the `Cookie` header, percent-decoded, or `undefined` when missing. Pair it with `setCookie(response, name, value, options?)` from `@hypx/server` to write cookies (values are percent-encoded on write). `options` accepts `domain`, `expires` (a `Date`), `httpOnly`, `maxAge`, `path` (default `/`), `sameSite` (`'Lax' | 'None' | 'Strict'`), and `secure`.
- `state<S>(req)` returns the application state bound with `withState()`, for one-argument handlers (it returns `undefined` when no state was bound). Two-argument handlers read `ctx.state` instead.
- Headers are on the request itself: `req.headers.get('x-client')`.

Body readers (`jsonBody`, `textBody`, `formBody`) run in the order you call them, so an auth check can short-circuit before the body is parsed. Each reader throws a `Rejection` when the body was already read.

Read a single query parameter when you do not need the rest.

```ts
import { json, query, router } from '@hypx/server'

const app = router()
  .get('/search', req => json({
    term: query(req, 'q')
  }))

const response = await app.fetch(new Request('http://localhost/search?q=hypx'))
console.log(await response.json())
```

## Validate with a Standard Schema

Pass a schema to the body readers, or call `validate(schema, value)` for other parsed data such as the query record. The schema must follow the Standard Schema spec, so any compatible validator works. Validation failures throw a `Rejection`. `validate()` returns the validated value directly for synchronous schemas and a promise for asynchronous ones, matching the Standard Schema `validate` contract; `await` works for both.

```ts
import type { StandardSchemaV1 } from '@hypx/server'

import { jsonBody, router, text } from '@hypx/server'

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

const app = router()
  .post('/double', async req => text(String((await jsonBody(req, bodySchema)).count * 2)))

const response = await app.fetch(new Request('http://localhost/double', {
  body: JSON.stringify({ count: 21 }),
  method: 'POST',
}))
console.log(await response.text())
```

Invalid input gives these responses.

- A body that is not valid JSON: `400` with the message `Invalid JSON body`.
- A malformed form body: `400` with the message `Invalid form body`.
- A JSON or form body that fails schema validation: `422`.
- Data that fails `validate()`: `400`.

Body schema failures are `422` because the content is well-formed but unprocessable; `validate()` is a generic guard for already-parsed data and reports `400`.

The error body is JSON. It contains an `error` message and, when a schema reported issues, an `issues` array.

## Throw a Rejection

Throw a `Rejection` in a handler to stop the request yourself. The router turns a thrown `Rejection` into a JSON response with the status and message you pass. Other errors pass through to the caller of `fetch`, unless an `onError` handler is set.

```ts
import { Rejection, router, text } from '@hypx/server'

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

Type the state with `router<AppState>()`. Read it as `ctx.state` in a two-argument handler, or with `state<AppState>(req)` in a one-argument handler. Call `withState()` with the value to bind it, before or after registering handlers. For standalone handlers, capturing the value in a closure is just as good and needs no binding.

```ts
import { json, router } from '@hypx/server'

interface AppState {
  prefix: string
}

const app = router<AppState>()
  .get('/items/:id', (_req, ctx) => json({ item: `${ctx.state.prefix}:${ctx.params.id}` }))
  .withState({ prefix: 'sku' })

const response = await app.fetch(new Request('http://localhost/items/7'))
console.log(await response.json())
```

## Request extensions

Create a key with `createExtension<T>()`. Store a value on a request with `setExtension()`. Read it anywhere with `getExtension()`. The name is only a label for debugging: each `createExtension()` call mints a distinct key, so two keys created with the same name are not interchangeable. Keep the returned key in a variable (or export it) and reuse it.

```ts
import { createExtension, getExtension, json, router, setExtension } from '@hypx/server'

const userKey = createExtension<{ role: string }>('user')

const app = router()
  .get('/me', req => json({ role: getExtension(req, userKey)?.role }))
  .layer(async (request, next) => {
    setExtension(request, userKey, { role: 'admin' })
    return next(request)
  })

const response = await app.fetch(new Request('http://localhost/me'))
console.log(await response.json())
```
