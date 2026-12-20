import type { LogEntry } from '../src/layers/logger.js'

import { describe, expect, it } from 'vitest'

import { createExtension, getExtension, json, jsonBody, param, router, state, text } from '../src/index.js'
import { authTokenKey, authUserKey, basicAuth, bearerAuth } from '../src/layers/auth.js'
import { bodyLimit } from '../src/layers/body-limit.js'
import { compress } from '../src/layers/compress.js'
import { cors } from '../src/layers/cors.js'
import { etag } from '../src/layers/etag.js'
import { logger } from '../src/layers/logger.js'
import { requestId, requestIdKey } from '../src/layers/request-id.js'
import { secureHeaders } from '../src/layers/secure-headers.js'
import { timeout } from '../src/layers/timeout.js'

describe('@hypx/server preset layers', () => {
  it('distinguishes router.layer() (global incl. fallback) from router.routeLayer() (matched routes only)', async () => {
    const app = router()
      .get('/ok', () => text('ok'))
      .routeLayer(async (req, next) => {
        const res = await next(req)
        res.headers.set('x-route-only', '1')
        return res
      })
      .layer(async (req, next) => {
        const res = await next(req)
        res.headers.set('x-global', '1')
        return res
      })

    const hit = await app.fetch(new Request('http://localhost/ok'))
    expect(hit.status).toBe(200)
    expect(hit.headers.get('x-route-only')).toBe('1')
    expect(hit.headers.get('x-global')).toBe('1')

    const miss = await app.fetch(new Request('http://localhost/missing'))
    expect(miss.status).toBe(404)
    expect(miss.headers.get('x-route-only')).toBeNull()
    expect(miss.headers.get('x-global')).toBe('1')
  })

  it('cors handles OPTIONS preflight and sets CORS headers via cors-edge', async () => {
    const app = router()
      .get('/data', () => json({ ok: true }))
      .layer(cors({ origin: 'https://example.com' }))

    const preflight = await app.fetch(new Request('http://localhost/data', {
      headers: {
        'access-control-request-method': 'GET',
        'origin': 'https://example.com',
      },
      method: 'OPTIONS',
    }))
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://example.com')

    const res = await app.fetch(new Request('http://localhost/data', {
      headers: { origin: 'https://example.com' },
    }))
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('https://example.com')
    expect(await res.json()).toEqual({ ok: true })
  })

  it('compress encodes response body with gzip when Accept-Encoding allows it', async () => {
    const payload = 'hello hypx '.repeat(200)
    const app = router()
      .get('/big', () => text(payload))
      .layer(compress({ threshold: 100 }))

    const res = await app.fetch(new Request('http://localhost/big', {
      headers: { 'accept-encoding': 'gzip' },
    }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(res.headers.get('vary')).toContain('Accept-Encoding')

    const decompressed = await new Response(
      res.body!.pipeThrough(new DecompressionStream('gzip')),
    ).text()
    expect(decompressed).toBe(payload)
  })

  it('logger records method, path, status, and duration', async () => {
    const entries: LogEntry[] = []
    const app = router()
      .get('/ping', () => text('pong'))
      .layer(logger(entry => entries.push(entry)))

    const res = await app.fetch(new Request('http://localhost/ping?x=1'))
    expect(res.status).toBe(200)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      method: 'GET',
      path: '/ping',
      status: 200,
    })
    expect(entries[0].durationMs).toBeGreaterThanOrEqual(0)
  })

  it('timeout returns 504 when handler exceeds limit and passes through fast handlers', async () => {
    const app = router()
      .get('/fast', () => text('ok'))
      .get('/slow', async () => new Promise(resolve => globalThis.setTimeout(() => resolve(text('late')), 80)))
      .layer(timeout(20))

    const fast = await app.fetch(new Request('http://localhost/fast'))
    expect(fast.status).toBe(200)
    expect(await fast.text()).toBe('ok')

    const slow = await app.fetch(new Request('http://localhost/slow'))
    expect(slow.status).toBe(504)
  })

  it('bearerAuth and basicAuth verify credentials and populate request extensions', async () => {
    const bearerApp = router()
      .get('/secret', req => json({
        token: getExtension(req, authTokenKey),
      }))
      .routeLayer(bearerAuth({ realm: 'api', token: 's3cr3t' }))

    const denied = await bearerApp.fetch(new Request('http://localhost/secret'))
    expect(denied.status).toBe(401)
    expect(denied.headers.get('www-authenticate')).toBe('Bearer realm="api"')

    const ok = await bearerApp.fetch(new Request('http://localhost/secret', {
      headers: { authorization: 'Bearer s3cr3t' },
    }))
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ token: 's3cr3t' })

    const basicApp = router()
      .get('/admin', req => json({
        user: getExtension(req, authUserKey),
      }))
      .routeLayer(basicAuth({ password: 'pw', username: 'alice' }))

    const basicOk = await basicApp.fetch(new Request('http://localhost/admin', {
      headers: { authorization: `Basic ${new TextEncoder().encode('alice:pw').toBase64()}` },
    }))
    expect(basicOk.status).toBe(200)
    expect(await basicOk.json()).toEqual({ user: 'alice' })
  })

  it('requestId propagates incoming header or generates UUID and exposes extension', async () => {
    const app = router()
      .get('/id', req => text(getExtension(req, requestIdKey) ?? ''))
      .layer(requestId())

    const echoed = await app.fetch(new Request('http://localhost/id', {
      headers: { 'x-request-id': 'req-123' },
    }))
    expect(echoed.headers.get('x-request-id')).toBe('req-123')
    expect(await echoed.text()).toBe('req-123')

    const generated = await app.fetch(new Request('http://localhost/id'))
    const headerId = generated.headers.get('x-request-id')
    expect(headerId).toBeTruthy()
    expect(await generated.text()).toBe(headerId)
  })

  it('bodyLimit rejects oversized payloads with 413 and allows smaller ones', async () => {
    const app = router()
      .post('/upload', async req => text(await req.text()))
      .routeLayer(bodyLimit({ maxSize: 8 }))

    const small = await app.fetch(new Request('http://localhost/upload', {
      body: 'hello',
      method: 'POST',
    }))
    expect(small.status).toBe(200)
    expect(await small.text()).toBe('hello')

    const large = await app.fetch(new Request('http://localhost/upload', {
      body: '1234567890',
      method: 'POST',
    }))
    expect(large.status).toBe(413)
  })

  it('secureHeaders applies defaults without overwriting handler headers', async () => {
    const app = router()
      .get('/page', () => text('ok', {
        headers: { 'x-frame-options': 'DENY' },
      }))
      .layer(secureHeaders({ contentSecurityPolicy: 'default-src \'self\'' }))

    const res = await app.fetch(new Request('http://localhost/page'))
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('content-security-policy')).toBe('default-src \'self\'')
  })

  it('etag computes SHA-256 ETag and returns 304 on If-None-Match', async () => {
    const app = router()
      .get('/doc', () => text('cached body'))
      .layer(etag())

    const first = await app.fetch(new Request('http://localhost/doc'))
    expect(first.status).toBe(200)
    const tag = first.headers.get('etag')
    expect(tag).toMatch(/^"[0-9a-f]{32}"$/)

    const second = await app.fetch(new Request('http://localhost/doc', {
      headers: { 'if-none-match': tag! },
    }))
    expect(second.status).toBe(304)
    expect(await second.text()).toBe('')
  })
})

describe('preset layer interaction fixes', () => {
  it('preserves auth extensions across bodyLimit in either layer order', async () => {
    const makeApp = (flip: boolean) => {
      const withAuth = router()
        .post('/x', async req => json({ body: await jsonBody(req), tok: getExtension(req, authTokenKey) ?? null }))
      const authed = withAuth.layer(bearerAuth({ token: 'secret' }))
      return flip
        ? authed.layer(bodyLimit({ maxSize: 1024 }))
        : router()
            .post('/x', async req => json({ body: await jsonBody(req), tok: getExtension(req, authTokenKey) ?? null }))
            .layer(bodyLimit({ maxSize: 1024 }))
            .layer(bearerAuth({ token: 'secret' }))
    }

    for (const flip of [false, true]) {
      const app = makeApp(flip)
      const res = await app.fetch(new Request('http://localhost/x', {
        body: '{"a":1}',
        headers: { 'authorization': 'Bearer secret', 'content-type': 'application/json' },
        method: 'POST',
      }))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        body: { a: 1 },
        tok: 'secret',
      })
    }
  })

  it('stores the verified user object under a custom extension key', async () => {
    interface User {
      id: number
      role: string
    }
    const userKey = createExtension<User>('test.user')
    const app = router()
      .get('/me', req => json({ user: getExtension(req, userKey) ?? null }))
      .layer(bearerAuth<User>({
        extensionKey: userKey,
        verify: token => token === 'good'
          ? { id: 7, role: 'admin' }
          : false,
      }))

    const ok = await app.fetch(new Request('http://localhost/me', {
      headers: { authorization: 'Bearer good' },
    }))
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({
      user: { id: 7, role: 'admin' },
    })

    const denied = await app.fetch(new Request('http://localhost/me', {
      headers: { authorization: 'Bearer bad' },
    }))
    expect(denied.status).toBe(401)
  })

  it('timeout returns 504 and swallows late handler rejections', async () => {
    const app = router()
      .get('/slow', async () => {
        // eslint-disable-next-line @masknet/prefer-timer-id -- test delay, nothing to clean up
        await new Promise(resolve => setTimeout(resolve, 60))
        throw new Error('late-boom')
      })
      .layer(timeout(10))

    const res = await app.fetch(new Request('http://localhost/slow'))
    expect(res.status).toBe(504)

    // Let the late rejection land; vitest fails the run on unhandled rejections.
    // eslint-disable-next-line @masknet/prefer-timer-id -- test delay, nothing to clean up
    await new Promise(resolve => setTimeout(resolve, 120))
  })
})

describe('auth error shape', () => {
  it('bearerAuth denial is JSON with www-authenticate', async () => {
    const app = router()
      .get('/secret', () => text('ok'))
      .routeLayer(bearerAuth({ realm: 'api', token: 's3cr3t' }))

    const res = await app.fetch(new Request('http://localhost/secret'))
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toBe('Bearer realm="api"')
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
  })
})

describe('request context propagation through bodyLimit', () => {
  it('state() and param() survive bodyLimit request replacement', async () => {
    const app = router<{ prefix: string }>()
      .post('/x/:id', async req => json({
        id: param(req, 'id'),
        prefix: state<{ prefix: string }>(req).prefix,
      }))
      .layer(bodyLimit({ maxSize: 1024 }))
      .withState({ prefix: 'sku' })

    const res = await app.fetch(new Request('http://localhost/x/7', {
      body: '{"a":1}',
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: '7', prefix: 'sku' })
  })
})
