import { describe, expect, it } from 'vitest'

import { serve, toBunServe } from '../src/bun.js'
import { json, jsonBody, query, router, text } from '../src/index.js'

describe('@hypx/server/bun adapter', () => {
  it('compiles static and param routes for Bun.serve native routes table', async () => {
    const app = router()
      .get('/', () => text('Hi'))
      .get('/id/:id', (_req, ctx) => text(`${ctx.params.id}:${query(_req, 'name')}`))
      .post('/json', async req => json(await jsonBody<{ ok: boolean }>(req)))
      .delete('/del/:id', (_req, ctx) => text(ctx.params.id))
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

describe('@hypx/server/bun serve with bound state', () => {
  it('accepts a state-bound router type', () => {
    interface AppState {
      prefix: string
    }
    const app = router<AppState>()
      .get('/', (_req, ctx) => text(ctx.state.prefix))
      .withState({ prefix: 'x' })

    // Under Node there is no Bun runtime; the type-level acceptance is the point.
    expect(() => serve(app)).toThrow('requires the Bun runtime')
  })
})
