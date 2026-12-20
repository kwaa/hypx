import type { StandardSchemaV1 } from '../src/index.js'

import { describe, expect, it } from 'vitest'

import {
  createExtension,
  extension,
  get,
  handler,
  headers,
  html,
  json,
  jsonBody,
  path,
  query,
  redirect,
  req,
  router,
  setExtension,
  state,
  status,
  text,
  textBody,
} from '../src/index.js'

const makeSchema = <T>(validate: (value: unknown) => T): StandardSchemaV1<unknown, T> => ({
  '~standard': {
    validate: (value) => {
      try {
        return {
          value: validate(value),
        }
      }
      catch (err) {
        return {
          issues: [
            {
              message: err instanceof Error
                ? err.message
                : 'invalid',
            },
          ],
        }
      }
    },
    vendor: 'test',
    version: 1,
  },
})

describe('@hypx/http core', () => {
  it('handles static, parameterized, and wildcard routes', async () => {
    const app = router()
      .get('/', () => text('Hi'))
      .get('/users/:id/posts/:postId', (_r, ctx) => json(ctx.params))
      .get('/files/*rest', (_r, ctx) => text(ctx.params.rest))

    const rootRes = await app.fetch(new Request('http://localhost/'))
    expect(rootRes.status).toBe(200)
    expect(await rootRes.text()).toBe('Hi')

    const paramRes = await app.fetch(new Request('http://localhost/users/42/posts/99'))
    expect(await paramRes.json()).toEqual({ id: '42', postId: '99' })

    const wildRes = await app.fetch(new Request('http://localhost/files/a/b/c.txt'))
    expect(await wildRes.text()).toBe('a/b/c.txt')

    const notFound = await app.fetch(new Request('http://localhost/missing'))
    expect(notFound.status).toBe(404)
  })

  it('supports Axum-style route composition, nest, merge, state, and fallback', async () => {
    interface AppState { prefix: string }

    const getItem = handler(
      [
        path<{ id: string }>(),
        state<AppState>(),
      ],
      ([p, s]) => json({ item: `${s.prefix}:${p.id}` }),
    )
    const deleteItem = handler([
      path<{ id: string }>(),
    ], ([p]) => status(204, null, {
      headers: { 'x-deleted': p.id },
    }))

    const items = router<AppState>().route('/:id', get(getItem).delete(deleteItem))
    const extra = router<AppState>().route('/ping', get(() => 'pong').post(() => 'posted'))

    const app = router<AppState>()
      .nest('/items', items)
      .merge(extra)
      .fallback(() => json({ error: 'custom 404' }, { status: 404 }))
      .withState({ prefix: 'sku' })

    const getRes = await app.fetch(new Request('http://localhost/items/7'))
    expect(await getRes.json()).toEqual({ item: 'sku:7' })

    const delRes = await app.fetch(new Request('http://localhost/items/7', { method: 'DELETE' }))
    expect(delRes.status).toBe(204)
    expect(delRes.headers.get('x-deleted')).toBe('7')

    const pingRes = await app.fetch(new Request('http://localhost/ping'))
    expect(await pingRes.text()).toBe('pong')

    const missRes = await app.fetch(new Request('http://localhost/unknown'))
    expect(missRes.status).toBe(404)
    expect(await missRes.json()).toEqual({ error: 'custom 404' })
  })

  it('runs declarative extractors with Standard Schema validation and rejections', async () => {
    const querySchema = makeSchema((raw) => {
      const obj = raw as Record<string, string>
      if (!obj.name)
        throw new Error('name required')
      return { name: obj.name }
    })

    const bodySchema = makeSchema((raw) => {
      const obj = raw as { count?: unknown }
      if (typeof obj.count !== 'number')
        throw new TypeError('count must be number')
      return { count: obj.count }
    })

    const app = router()
      .get('/id/:id', handler(
        [
          path<{ id: string }>(),
          query(querySchema),
          headers(),
        ],
        ([p, q, h]) => text(`${p.id} ${q.name}`, {
          headers: { 'x-powered-by': h.get('x-client') ?? 'hypx' },
        }),
      ))
      .post('/json', handler(
        [
          jsonBody(bodySchema),
          req(),
        ],
        ([body, request]) => json({ count: body.count, method: request.method }),
      ))
      .post('/text', handler([
        textBody(),
      ], ([body]) => html(`<p>${body}</p>`)))
      .get('/old', () => redirect('/new', 301))

    const okRes = await app.fetch(new Request('http://localhost/id/10?name=hypx', {
      headers: { 'x-client': 'bench' },
    }))
    expect(await okRes.text()).toBe('10 hypx')
    expect(okRes.headers.get('x-powered-by')).toBe('bench')

    const badQuery = await app.fetch(new Request('http://localhost/id/10'))
    expect(badQuery.status).toBe(400)

    const okJson = await app.fetch(new Request('http://localhost/json', {
      body: JSON.stringify({ count: 3 }),
      method: 'POST',
    }))
    expect(await okJson.json()).toEqual({ count: 3, method: 'POST' })

    const invalidJson = await app.fetch(new Request('http://localhost/json', {
      body: '{not-json',
      method: 'POST',
    }))
    expect(invalidJson.status).toBe(400)

    const schemaFail = await app.fetch(new Request('http://localhost/json', {
      body: JSON.stringify({ count: 'nope' }),
      method: 'POST',
    }))
    expect(schemaFail.status).toBe(422)

    const textRes = await app.fetch(new Request('http://localhost/text', {
      body: 'hello',
      method: 'POST',
    }))
    expect(await textRes.text()).toBe('<p>hello</p>')
    expect(textRes.headers.get('content-type')).toContain('text/html')

    const redirRes = await app.fetch(new Request('http://localhost/old'))
    expect(redirRes.status).toBe(301)
    expect(redirRes.headers.get('location')).toBe('/new')
  })

  it('composes Tower-style onion layers in registration order', async () => {
    const trace: string[] = []
    const app = router()
      .get('/layered', () => {
        trace.push('handler')
        return text('done')
      })
      .layer(async (request, next) => {
        trace.push('inner:before')
        const res = await next(request)
        trace.push('inner:after')
        return res
      })
      .layer(async (request, next) => {
        trace.push('outer:before')
        const res = await next(request)
        trace.push('outer:after')
        return res
      })

    const res = await app.fetch(new Request('http://localhost/layered'))
    expect(await res.text()).toBe('done')
    expect(trace).toEqual([
      'outer:before',
      'inner:before',
      'handler',
      'inner:after',
      'outer:after',
    ])
  })

  it('supports matchit-style {param}, {*rest}, and overlapping prefix backtracking', async () => {
    const app = router()
      .get('/users/me/profile', () => text('static-me'))
      .get('/users/{id}/settings', (_r, ctx) => text(`settings:${ctx.params.id}`))
      .get('/assets/{*path}', (_r, ctx) => text(`asset:${ctx.params.path}`))

    expect(await (await app.fetch(new Request('http://localhost/users/me/profile'))).text()).toBe('static-me')
    // Backtracks from static "me" to {id} when trailing segment is "/settings"
    expect(await (await app.fetch(new Request('http://localhost/users/me/settings'))).text()).toBe('settings:me')
    expect(await (await app.fetch(new Request('http://localhost/users/42/settings'))).text()).toBe('settings:42')
    expect(await (await app.fetch(new Request('http://localhost/assets/img/logo.png'))).text()).toBe('asset:img/logo.png')
  })

  it('supports single-key query(), request extensions, and static Response passthrough for Bun', async () => {
    const userExt = createExtension<{ role: string }>('user')
    const staticOk = text('static-ok')

    const app = router()
      .get('/static', staticOk)
      .get('/search', handler([
        query('q'),
        extension(userExt),
      ], ([q, u]) => json({ q, role: u?.role })))
      .layer(async (request, next) => {
        setExtension(request, userExt, { role: 'admin' })
        return next(request)
      })

    const res1 = await app.fetch(new Request('http://localhost/search?q=hypx&extra=1#frag'))
    expect(await res1.json()).toEqual({ q: 'hypx', role: 'admin' })

    const res2 = await app.fetch(new Request('http://localhost/static'))
    expect(await res2.text()).toBe('static-ok')
  })
})
