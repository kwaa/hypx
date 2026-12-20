import type { IntoResponse, Next, StandardSchemaV1 } from '../src/index.js'

import { describe, expect, it } from 'vitest'

import {
  cookie,
  createExtension,
  formBody,
  getExtension,
  html,
  json,
  jsonBody,
  param,
  query,
  redirect,
  router,
  setCookie,
  setExtension,
  status,
  text,
  textBody,
  validate,
  withHeader,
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

describe('@hypx/server core', () => {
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

    const items = router<AppState>()
      .get('/:id', (_req, ctx) => json({ item: `${ctx.state.prefix}:${ctx.params.id}` }))
      .delete('/:id', (_req, ctx) => status(204, null, {
        headers: { 'x-deleted': ctx.params.id },
      }))
    const extra = router<AppState>().get('/ping', () => 'pong').post('/ping', () => 'posted')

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
      .get('/id/:id', async (req, ctx) => {
        const q = await validate(querySchema, query(req))
        return text(`${ctx.params.id} ${q.name}`, {
          headers: { 'x-powered-by': req.headers.get('x-client') ?? 'hypx' },
        })
      })
      .post('/json', async (req) => {
        const body = await jsonBody(req, bodySchema)
        return json({ count: body.count, method: req.method })
      })
      .post('/text', async req => html(`<p>${await textBody(req)}</p>`))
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
      .get('/search', req => json({
        q: query(req, 'q'),
        role: getExtension(req, userExt)?.role,
      }))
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

describe('@hypx/server error handling and routing semantics', () => {
  it('routes thrown errors to onError for sync and async handlers', async () => {
    const app = router()
      .get('/sync', () => {
        throw new Error('sync-boom')
      })
      .get('/async', async () => {
        throw new Error('async-boom')
      })
      .get('/ok', () => text('ok'))
      .onError((err) => {
        const message = err instanceof Error
          ? err.message
          : 'unknown'
        return json({ caught: message }, { status: 500 })
      })

    const r1 = await app.fetch(new Request('http://localhost/sync'))
    expect(r1.status).toBe(500)
    expect(await r1.json()).toEqual({ caught: 'sync-boom' })

    const r2 = await app.fetch(new Request('http://localhost/async'))
    expect(r2.status).toBe(500)
    expect(await r2.json()).toEqual({ caught: 'async-boom' })

    const r3 = await app.fetch(new Request('http://localhost/ok'))
    expect(r3.status).toBe(200)
  })

  it('does not route schema Rejections through onError', async () => {
    // jsonBody with a schema that reports issues yields a 422 Rejection before onError
    const issueSchema: StandardSchemaV1<unknown, { name: string }> = {
      '~standard': {
        validate: () => ({
          issues: [
            {
              message: 'name required',
              path: ['name'],
            },
          ],
        }),
        vendor: 'test',
        version: 1,
      },
    }
    const app = router()
      .post('/users', async req => json(await jsonBody(req, issueSchema)))
      .onError(() => json({ caught: true }, { status: 500 }))

    const res = await app.fetch(new Request('http://localhost/users', {
      body: '{"name":1}',
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    }))
    expect(res.status).toBe(422)
    const body = await res.json() as { error: string, issues: unknown[] }
    expect(body.error).toBe('Validation failed')
    expect(body.issues).toHaveLength(1)
  })

  it('returns 405 with Allow for method mismatch even with a custom fallback', async () => {
    const app = router()
      .get('/todos/:id', (_req, ctx) => text(`todo:${ctx.params.id}`))
      .post('/todos', () => text('created'))

    const r1 = await app.fetch(new Request('http://localhost/todos/42', { method: 'POST' }))
    expect(r1.status).toBe(405)
    expect(r1.headers.get('content-type')).toContain('text/plain')
    expect(r1.headers.get('allow')).toContain('GET')
    expect(r1.headers.get('allow')).toContain('HEAD')

    const r2 = await app.fetch(new Request('http://localhost/todos', { method: 'GET' }))
    expect(r2.status).toBe(405)
    expect(r2.headers.get('allow')).toContain('POST')

    const withFallback = router()
      .get('/only-get', () => text('g'))
      .fallback(() => text('custom-fallback', { status: 404 }))
    const r3 = await withFallback.fetch(new Request('http://localhost/only-get', { method: 'POST' }))
    expect(r3.status).toBe(405)
    expect(r3.headers.get('allow')).toContain('GET')

    const customNotAllowed = router()
      .get('/only-get', () => text('g'))
      .fallback(() => text('custom-fallback', { status: 404 }))
      .methodNotAllowed(() => json({ error: 'method not allowed' }, { status: 405 }))
    const r4 = await customNotAllowed.fetch(new Request('http://localhost/only-get', { method: 'POST' }))
    expect(r4.status).toBe(405)
    expect(await r4.json()).toEqual({ error: 'method not allowed' })
  })

  it('answers HEAD from GET routes with an empty body', async () => {
    const app = router()
      .get('/thing', () => text('body-content', {
        headers: { 'x-custom': 'yes' },
      }))
      .get('/users/:id', (_req, ctx) => json({ id: ctx.params.id }))
      .head('/explicit', () => text('explicit-head'))

    const r1 = await app.fetch(new Request('http://localhost/thing', { method: 'HEAD' }))
    expect(r1.status).toBe(200)
    expect(r1.headers.get('x-custom')).toBe('yes')
    expect(await r1.text()).toBe('')

    const r2 = await app.fetch(new Request('http://localhost/users/7', { method: 'HEAD' }))
    expect(r2.status).toBe(200)
    expect(await r2.text()).toBe('')

    const r3 = await app.fetch(new Request('http://localhost/explicit', { method: 'HEAD' }))
    expect(r3.status).toBe(200)
  })

  it('applies layer() regardless of registration order, routeLayer() only to prior routes', async () => {
    const tag = (name: string) => async (request: Request, next: Next) => {
      const res = await next(request)
      const headers = new Headers(res.headers)
      headers.set(`x-${name}`, '1')
      return new Response(res.body, { headers, status: res.status })
    }

    const app = router()
      .layer(tag('global'))
      .get('/a', () => text('a'))
      .routeLayer(tag('routed'))
      .get('/b', () => text('b'))

    const ra = await app.fetch(new Request('http://localhost/a'))
    expect(ra.headers.get('x-global')).toBe('1')
    expect(ra.headers.get('x-routed')).toBe('1')

    const rb = await app.fetch(new Request('http://localhost/b'))
    expect(rb.headers.get('x-global')).toBe('1')
    expect(rb.headers.get('x-routed')).toBeNull()

    const r404 = await app.fetch(new Request('http://localhost/nope'))
    expect(r404.headers.get('x-global')).toBe('1')
    expect(r404.headers.get('x-routed')).toBeNull()
  })

  it('merge and nest preserve sub layers, fallback, and onError', async () => {
    const tagSub = async (request: Request, next: Next) => {
      const res = await next(request)
      const headers = new Headers(res.headers)
      headers.set('x-sub', '1')
      return new Response(res.body, { headers, status: res.status })
    }
    const sub = router()
      .get('/s', () => text('s'))
      .get('/boom', () => {
        throw new Error('sub-boom')
      })
      .layer(tagSub)
      .fallback(() => text('sub-fallback', { status: 404 }))
      .onError(() => json({ caught: 'sub' }, { status: 500 }))

    const merged = router()
      .get('/open', () => text('open'))
      .merge(sub)

    const rm = await merged.fetch(new Request('http://localhost/s'))
    expect(rm.headers.get('x-sub')).toBe('1')

    const rMergeFallback = await merged.fetch(new Request('http://localhost/unknown'))
    expect(await rMergeFallback.text()).toBe('sub-fallback')

    const rMergeError = await merged.fetch(new Request('http://localhost/boom'))
    expect(rMergeError.status).toBe(500)
    expect(await rMergeError.json()).toEqual({ caught: 'sub' })

    const nested = router().nest('/api', sub)
    const rn = await nested.fetch(new Request('http://localhost/api/s'))
    expect(rn.headers.get('x-sub')).toBe('1')
    expect(await rn.text()).toBe('s')

    const rNestFallback = await nested.fetch(new Request('http://localhost/api/unknown'))
    expect(await rNestFallback.text()).toBe('sub-fallback')

    const rOutside = await nested.fetch(new Request('http://localhost/outside'))
    expect(rOutside.status).toBe(404)
    expect(await rOutside.text()).toBe('Not Found')
  })

  it('reads path params via param() and returns undefined for unknown names', async () => {
    const app = router()
      .get('/users/:id', req => text(`user:${param(req, 'id')}`))
      .get('/missing/:id', req => text(`user:${param(req, 'idd') ?? 'missing'}`))

    const ok = await app.fetch(new Request('http://localhost/users/42'))
    expect(await ok.text()).toBe('user:42')

    const missing = await app.fetch(new Request('http://localhost/missing/42'))
    expect(await missing.text()).toBe('user:missing')
  })

  it('decodes percent-encoded path params', async () => {
    const app = router()
      .get('/users/:id', (_req, ctx) => text(ctx.params.id))
      .get('/files/{*rest}', (_req, ctx) => text(ctx.params.rest))

    expect(await (await app.fetch(new Request('http://localhost/users/a%20b'))).text()).toBe('a b')
    expect(await (await app.fetch(new Request('http://localhost/users/a%2Fb'))).text()).toBe('a/b')
    expect(await (await app.fetch(new Request('http://localhost/users/a+b'))).text()).toBe('a+b')
    expect(await (await app.fetch(new Request('http://localhost/users/%ZZ'))).text()).toBe('%ZZ')
    expect(await (await app.fetch(new Request('http://localhost/files/x%20y/z'))).text()).toBe('x y/z')
  })

  it('hardens handler return values', async () => {
    const app = router()
      .get('/obj', () => ({ hello: 1 }))
      .get('/undef', () => undefined)
      .get('/bin', () => new Uint8Array([104, 105]))

    const r1 = await app.fetch(new Request('http://localhost/obj'))
    expect(r1.status).toBe(200)
    expect(r1.headers.get('content-type')).toContain('application/json')
    expect(await r1.json()).toEqual({ hello: 1 })

    const r2 = await app.fetch(new Request('http://localhost/undef'))
    expect(r2.status).toBe(200)
    expect(await r2.text()).toBe('')

    const r3 = await app.fetch(new Request('http://localhost/bin'))
    expect(r3.status).toBe(200)
    expect(await r3.text()).toBe('hi')
  })

  it('rejects double body reads with a 400 Rejection', async () => {
    const app = router()
      .post('/b', async (req) => {
        const body = await jsonBody(req)
        await textBody(req)
        return json({ body })
      })

    const res = await app.fetch(new Request('http://localhost/b', {
      body: '{"a":1}',
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Request body already read' })
  })
})

describe('@hypx/server JS-natural conveniences', () => {
  it('reads ctx.state in handlers registered after withState()', async () => {
    interface AppState {
      prefix: string
    }
    const app = router<AppState>()
      .withState({ prefix: 'sku' })
      .get('/items/:id', (_req, ctx) => json({ item: `${ctx.state.prefix}:${ctx.params.id}` }))
      .get('/via-ctx', (_req, ctx) => text(ctx.state.prefix))

    const r1 = await app.fetch(new Request('http://localhost/items/9'))
    expect(await r1.json()).toEqual({ item: 'sku:9' })

    const r2 = await app.fetch(new Request('http://localhost/via-ctx'))
    expect(await r2.text()).toBe('sku')
  })

  it('app.request() builds requests against a dummy base', async () => {
    const app = router()
      .get('/hello/:name', (_req, ctx) => text(`hi ${ctx.params.name}`))
      .post('/echo', async req => json(await jsonBody(req)))

    const r1 = await app.request('/hello/world')
    expect(await r1.text()).toBe('hi world')

    const r2 = await app.request('/echo', {
      body: '{"a":1}',
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    })
    expect(await r2.json()).toEqual({ a: 1 })
  })

  it('notFound() is an alias for fallback()', async () => {
    const app = router()
      .get('/here', () => text('here'))
      .notFound(() => text('gone', { status: 404 }))

    const res = await app.fetch(new Request('http://localhost/there'))
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('gone')
  })

  it('extracts form bodies and cookies', async () => {
    const app = router()
      .post('/form', async (req) => {
        const form = await formBody(req)
        return json({ name: form.name, session: cookie(req, 'session') ?? null })
      })

    const form = new FormData()
    form.set('name', 'hypx')
    const res = await app.fetch(new Request('http://localhost/form', {
      body: form,
      headers: { cookie: 'theme=dark; session=abc123' },
      method: 'POST',
    }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ name: 'hypx', session: 'abc123' })
  })

  it('malformed form body is a 400 Rejection, not a raw parse throw', async () => {
    const app = router()
      .post('/form', async (req) => {
        await formBody(req)
        return text('ok')
      })

    const res = await app.fetch(new Request('http://localhost/form', {
      body: 'garbage with no matching boundary',
      headers: { 'content-type': 'multipart/form-data; boundary=ZZZ' },
      method: 'POST',
    }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid form body' })
  })

  it('withHeader mutates and returns the response', async () => {
    const app = router()
      .get('/x', () => withHeader(text('x'), 'x-added', 'yes'))

    const res = await app.fetch(new Request('http://localhost/x'))
    expect(res.headers.get('x-added')).toBe('yes')
    expect(await res.text()).toBe('x')
  })
})

describe('@hypx/server per-route layers and cookie writing', () => {
  it('scopes middleware to a single route with variadic verb arguments', async () => {
    const requireAuth = async (request: Request, next: Next): Promise<Response> =>
      request.headers.get('authorization') === 'Bearer secret'
        ? next(request)
        : json({ error: 'unauthorized' }, { status: 401 })

    const app = router()
      .get('/health', () => text('ok'))
      .post('/tasks', requireAuth, () => json({ created: true }, { status: 201 }))

    const pub = await app.fetch(new Request('http://localhost/health'))
    expect(pub.status).toBe(200)

    const denied = await app.fetch(new Request('http://localhost/tasks', { method: 'POST' }))
    expect(denied.status).toBe(401)
    expect(await denied.json()).toEqual({ error: 'unauthorized' })

    const ok = await app.fetch(new Request('http://localhost/tasks', {
      headers: { authorization: 'Bearer secret' },
      method: 'POST',
    }))
    expect(ok.status).toBe(201)
  })

  it('round-trips cookies through setCookie and cookie()', async () => {
    const app = router()
      .get('/login', () => setCookie(json({ ok: true }), 'session', 'a b&c', { httpOnly: true }))
      .get('/me', req => json({ session: cookie(req, 'session') ?? null }))

    const login = await app.fetch(new Request('http://localhost/login'))
    const setCookieHeader = login.headers.get('set-cookie')
    expect(setCookieHeader).toContain('session=a%20b%26c')
    expect(setCookieHeader).toContain('HttpOnly')

    const me = await app.fetch(new Request('http://localhost/me', {
      headers: { cookie: 'session=a%20b%26c' },
    }))
    expect(await me.json()).toEqual({ session: 'a b&c' })
  })

  it('validate() returns synchronously for synchronous schemas', async () => {
    const schema: StandardSchemaV1<unknown, { count: number }> = {
      '~standard': {
        validate: value => ({
          value: value as { count: number },
        }),
        vendor: 'test',
        version: 1,
      },
    }
    const result = validate(schema, { count: 2 })
    expect(result).not.toBeInstanceOf(Promise)
    expect(result).toEqual({ count: 2 })
    expect(await validate(schema, { count: 3 })).toEqual({ count: 3 })
  })
})

describe('@hypx/http DX round-2 fixes', () => {
  it('auto-fills Allow on custom methodNotAllowed responses', async () => {
    const app = router()
      .get('/thing', () => text('g'))
      .methodNotAllowed(() => json({ error: 'method not allowed' }, { status: 405 }))

    const res = await app.fetch(new Request('http://localhost/thing', { method: 'DELETE' }))
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET, HEAD')
    expect(await res.json()).toEqual({ error: 'method not allowed' })

    const customAllow = router()
      .get('/thing', () => text('g'))
      .methodNotAllowed(() => json({ error: 'method not allowed' }, {
        headers: { allow: 'GET' },
        status: 405,
      }))
    const res2 = await customAllow.fetch(new Request('http://localhost/thing', { method: 'DELETE' }))
    expect(res2.headers.get('allow')).toBe('GET')
  })

  it('nest adopts sub methodNotAllowed under its prefix only', async () => {
    const sub = router()
      .get('/thing', () => text('g'))
      .methodNotAllowed(() => json({ error: 'sub-mna' }, { status: 405 }))
    const app = router()
      .get('/outside', () => text('out'))
      .nest('/api', sub)

    const inside = await app.fetch(new Request('http://localhost/api/thing', { method: 'DELETE' }))
    expect(inside.status).toBe(405)
    expect(inside.headers.get('allow')).toBe('GET, HEAD')
    expect(await inside.json()).toEqual({ error: 'sub-mna' })

    const outside = await app.fetch(new Request('http://localhost/outside', { method: 'DELETE' }))
    expect(outside.status).toBe(405)
    expect(outside.headers.get('allow')).toBe('GET, HEAD')
    expect(await outside.text()).toBe('Method Not Allowed')
  })

  it('validate() returns synchronously for sync schemas', async () => {
    const syncSchema: StandardSchemaV1<unknown, { n: number }> = {
      '~standard': {
        validate: value => ({
          value: value as { n: number },
        }),
        vendor: 'test',
        version: 1,
      },
    }
    const asyncSchema: StandardSchemaV1<unknown, { n: number }> = {
      '~standard': {
        validate: async value => ({
          value: value as { n: number },
        }),
        vendor: 'test',
        version: 1,
      },
    }

    const direct = validate(syncSchema, { n: 3 })
    expect(direct).not.toBeInstanceOf(Promise)
    expect(direct).toEqual({ n: 3 })
    await expect(validate(asyncSchema, { n: 4 })).resolves.toEqual({ n: 4 })
  })

  it('setCookie supports expires and domain attributes', async () => {
    const app = router()
      .get('/login', () => setCookie(text('ok'), 'session', 'abc', {
        domain: 'example.com',
        expires: new Date('2030-01-02T03:04:05Z'),
        httpOnly: true,
      }))

    const res = await app.fetch(new Request('http://localhost/login'))
    const header = res.headers.get('set-cookie') ?? ''
    expect(header).toContain('session=abc')
    expect(header).toContain('Domain=example.com')
    expect(header).toContain('Expires=Wed, 02 Jan 2030 03:04:05 GMT')
    expect(header).toContain('HttpOnly')
  })
})

describe('intoResponse accepts interface-typed payloads', () => {
  it('returns an interface instance directly from a handler', async () => {
    interface Task {
      done: boolean
      id: string
      title: string
    }

    const app = router()
      .get('/task', (): IntoResponse => {
        const task: Task = { done: false, id: '1', title: 'seed' }
        return task
      })

    const res = await app.fetch(new Request('http://localhost/task'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ done: false, id: '1', title: 'seed' })
  })
})

describe('mixed path parameter styles', () => {
  it('infers every param across brace, colon, and wildcard segments', async () => {
    const app = router()
      .get('/buckets/{bucket}/files/{*filepath}', (_req, ctx) => text(`${ctx.params.bucket}:${ctx.params.filepath}`))
      .get('/mix/{a}/:b', (_req, ctx) => text(`${ctx.params.a}:${ctx.params.b}`))
      .get('/rest/*', (_req, ctx) => text(ctx.params['*']))

    expect(await (await app.fetch(new Request('http://localhost/buckets/photos/files/a/b.txt'))).text()).toBe('photos:a/b.txt')
    expect(await (await app.fetch(new Request('http://localhost/mix/one/two'))).text()).toBe('one:two')
    expect(await (await app.fetch(new Request('http://localhost/rest/deep/path'))).text()).toBe('deep/path')
  })
})
