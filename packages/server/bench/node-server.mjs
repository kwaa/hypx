import process from 'node:process'

import { createServer } from 'node:http'

import { node as elysiaNode } from '@elysiajs/node'
import { serve as honoServe } from '@hono/node-server'
import { Elysia } from 'elysia'
import { getQuery, getRouterParams, H3, readBody, setHeader, toNodeHandler } from 'h3'
import { Hono } from 'hono'

// eslint-disable-next-line antfu/no-import-dist -- Benchmark measures built output
import { handler, json, jsonBody, path, query, router, text } from '../dist/index.js'
// eslint-disable-next-line antfu/no-import-dist -- Benchmark measures built output
import { serve as hypxServe } from '../dist/node.js'

const target = process.argv[2] ?? 'hypx'

const printListeningPort = (server) => {
  server.once('listening', () => {
    const addr = server.address()
    if (addr && typeof addr === 'object')
      process.stdout.write(`${addr.port}\n`)
  })
}

if (target === 'hypx') {
  const hypxApp = router()
    .get('/', () => text('Hi'))
    .get('/id/:id', handler(
      [
        path(),
        query('name'),
      ],
      ([p, name]) => text(`${p.id} ${name ?? ''}`, {
        headers: { 'x-powered-by': 'benchmark' },
      }),
    ))
    .post('/json', handler(
      [
        jsonBody(),
      ],
      ([body]) => json(body),
    ))

  printListeningPort(hypxServe(hypxApp, { hostname: '127.0.0.1', port: 0 }))
}
else if (target === 'elysia') {
  const elysiaApp = new Elysia({
    adapter: elysiaNode(),
  })
    .get('/', () => 'Hi')
    .get('/id/:id', ({ params, query: q }) => new Response(`${params.id} ${q.name}`, {
      headers: { 'x-powered-by': 'benchmark' },
    }))
    .post('/json', ({ body }) => body)

  elysiaApp.listen({ hostname: '127.0.0.1', port: 0 }, (serverInfo) => {
    // The adapter callback reports the configured port (0), so read the
    // bound port from the underlying Node server it wraps.
    const nodeServer = serverInfo.raw?.node?.server
    if (nodeServer === undefined) {
      process.stderr.write('elysia (node): no underlying server exposed\n')
      process.exit(1)
    }
    printListeningPort(nodeServer)
  })
}
else if (target === 'hono') {
  const honoApp = new Hono()
    .get('/', c => c.text('Hi'))
    .get('/id/:id', c => c.text(`${c.req.param('id')} ${c.req.query('name')}`, 200, {
      'x-powered-by': 'benchmark',
    }))
    .post('/json', async (c) => {
      const body = await c.req.json()
      return c.json(body)
    })

  honoServe({ fetch: honoApp.fetch, hostname: '127.0.0.1', port: 0 }, (info) => {
    process.stdout.write(`${info.port}\n`)
  })
}
else if (target === 'h3') {
  const h3App = new H3()
    .get('/', () => 'Hi')
    .get('/id/:id', (event) => {
      setHeader(event, 'x-powered-by', 'benchmark')
      const params = getRouterParams(event)
      const q = getQuery(event)
      return `${params.id} ${String(q.name)}`
    })
    .post('/json', async event => readBody(event))

  const server = createServer(toNodeHandler(h3App))
  server.listen(0, '127.0.0.1', () => {
    const addr = server.address()
    if (addr && typeof addr === 'object')
      process.stdout.write(`${addr.port}\n`)
  })
}
else {
  process.stderr.write(`unknown bench target: ${target}\n`)
  process.exit(1)
}
