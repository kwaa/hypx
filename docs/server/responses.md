# Responses

Handlers can return a string or a `Response`. A string becomes a plain `Response` with that body. Use the response helpers when you need a content type or a status.

- `text(body, init?)` returns a text response.
- `json(data, init?)` returns a JSON response and sets `application/json; charset=utf-8` unless you set a content type in `init`.
- `html(body, init?)` returns an HTML response and sets `text/html; charset=utf-8` unless you set a content type in `init`.
- `status(code, body?, init?)` returns a response with the given status code.
- `redirect(location, code?)` returns a redirect response. The default code is `302`.

```ts
import { html, json, redirect, router, status, text } from '@hypx/server'

const app = router()
  .get('/text', () => text('plain'))
  .get('/json', () => json({ ok: true }))
  .get('/html', () => html('<p>hi</p>'))
  .get('/gone', () => status(410, 'gone'))
  .get('/old', () => redirect('/new', 301))

const response = await app.fetch(new Request('http://localhost/old'))
console.log(response.status)
console.log(response.headers.get('location'))
```

## Static Response

Pass a `Response` as the handler when the route never changes. The router clones it on each request.

```ts
import { router, text } from '@hypx/server'

const app = router()
  .get('/static', text('static-ok'))

const response = await app.fetch(new Request('http://localhost/static'))
console.log(await response.text())
```

## Streaming

Return a `Response` with a `ReadableStream` body to stream chunks as they are produced.

```ts
import { router } from '@hypx/server'

const app = router()
  .get('/stream', () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.enqueue(encoder.encode('one'))
        controller.enqueue(encoder.encode('two'))
        controller.enqueue(encoder.encode('three'))
        controller.close()
      },
    })
    return new Response(stream, {
      headers: { 'content-type': 'text/plain' },
    })
  })
```
