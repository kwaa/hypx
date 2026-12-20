import type { AddressInfo } from 'node:net'

import { afterEach, describe, expect, it } from 'vitest'

import { handler, headers, json, jsonBody, path, query, router, text, textBody } from '../src/index.js'
import { serve } from '../src/node.js'

describe('@hypx/http/node adapter', () => {
  const servers: ReturnType<typeof serve>[] = []

  afterEach(async () => {
    for (const s of servers.splice(0))
      await new Promise<void>(resolve => s.close(() => resolve()))
  })

  it('serves static, parameterized, query, header, and JSON POST routes over node:http', async () => {
    const app = router()
      .get('/', () => text('Hi'))
      .get('/id/:id', handler([
        path<{ id: string }>(),
        query(),
        headers(),
      ], ([p, q, h]) =>
        text(`${p.id}:${q.name}`, {
          headers: { 'x-powered-by': h.get('x-client') ?? 'benchmark' },
        })))
      .post('/json', handler([
        jsonBody<{ count: number }>(),
      ], ([b]) => json({ doubled: b.count * 2 })))
      .post('/text', handler([
        textBody(),
      ], ([b]) => text(`echo:${b}`)))

    const server = serve(app, { hostname: '127.0.0.1', port: 0 })
    servers.push(server)
    await new Promise<void>(resolve => server.once('listening', resolve))
    const { port } = server.address() as AddressInfo
    const base = `http://127.0.0.1:${port}`

    const r1 = await fetch(`${base}/`)
    expect(r1.status).toBe(200)
    expect(await r1.text()).toBe('Hi')

    const r2 = await fetch(`${base}/id/42?name=node`, {
      headers: { 'x-client': 'hypx' },
    })
    expect(await r2.text()).toBe('42:node')
    expect(r2.headers.get('x-powered-by')).toBe('hypx')

    const r3 = await fetch(`${base}/json`, {
      body: JSON.stringify({ count: 21 }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    })
    expect(r3.status).toBe(200)
    expect(await r3.json()).toEqual({ doubled: 42 })

    const r4 = await fetch(`${base}/text`, {
      body: 'hello-lazy',
      method: 'POST',
    })
    expect(r4.status).toBe(200)
    expect(await r4.text()).toBe('echo:hello-lazy')

    const r5 = await fetch(`${base}/missing`)
    expect(r5.status).toBe(404)
  })
})
