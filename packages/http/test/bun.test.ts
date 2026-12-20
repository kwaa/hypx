import { describe, expect, it } from 'vitest'

import { toBunServe } from '../src/bun.js'
import { del, get, handler, json, jsonBody, path, post, query, router, text } from '../src/index.js'

describe('@hypx/http/bun adapter', () => {
  it('compiles static and param routes for Bun.serve native routes table', async () => {
    const app = router()
      .route('/', get(() => text('Hi')))
      .route('/id/:id', get(handler([
        path<{ id: string }>(),
        query(),
      ], ([p, q]) => text(`${p.id}:${q.name}`))))
      .route('/json', post(handler([
        jsonBody<{ ok: boolean }>(),
      ], ([b]) => json(b))))
      .route('/del/:id', del(handler([
        path<{ id: string }>(),
      ], ([p]) => text(p.id))))
      .get('/files/*rest', (_r, ctx) => text(ctx.params.rest))

    const bunConfig = toBunServe(app)
    expect(Object.keys(bunConfig.routes).sort((a, b) => a.localeCompare(b))).toEqual(['/', '/del/:id', '/id/:id', '/json'])

    const rootEntry = bunConfig.routes['/']
    expect(rootEntry).not.toBeInstanceOf(Response)
    const rootHandler = (rootEntry as Record<string, unknown>).GET
    expect(typeof rootHandler).toBe('function')
    const rootRes = await (rootHandler as (r: Request) => Promise<Response> | Response)(new Request('http://localhost/'))
    expect(await rootRes.text()).toBe('Hi')

    const paramReq = Object.assign(new Request('http://localhost/id/7?name=bun'), {
      params: { id: '7' },
    })
    const paramEntry = bunConfig.routes['/id/:id'] as Record<string, (r: Request) => Promise<Response> | Response>
    const paramRes = await paramEntry.GET(paramReq)
    expect(await paramRes.text()).toBe('7:bun')

    // Wildcard falls back cleanly to fetch
    const wildRes = await bunConfig.fetch(new Request('http://localhost/files/x/y'))
    expect(await wildRes.text()).toBe('x/y')
  })

  it('passes static Response directly for sole GET routes', () => {
    const staticOk = text('static-ok')
    const plainApp = router().get('/static', staticOk)
    expect(toBunServe(plainApp).routes['/static']).toBe(staticOk)
  })
})
