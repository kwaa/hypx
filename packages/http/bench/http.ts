// Workloads modeled after SaltyAom/bun-http-framework-benchmark: static text,
// path param + query + response header, JSON round-trip, deep multi-param
// routing, and middleware layering. `rou3` is router-only, so it is excluded
// from the middleware workload. Every iteration builds a fresh `Request`
// (body streams are single-use, and this keeps construction cost uniform).
import assert from 'node:assert/strict'
import process from 'node:process'

import { Elysia } from 'elysia'
import { getQuery, getRouterParams, H3, readBody, setHeader } from 'h3'
import { Hono } from 'hono'
import { bench, boxplot, group, run, summary } from 'mitata'
import { addRoute, createRouter, findRoute } from 'rou3'

// Benchmarks measure the built output, not the sources.
/* eslint-disable antfu/no-import-dist */
import { handler, json, jsonBody, path, query, router, text } from '../dist/index.js'
/* eslint-enable antfu/no-import-dist */

type FetchFn = (request: Request) => Promise<Response> | Response

interface Framework {
  readonly fetch: FetchFn
  readonly layeredFetch?: FetchFn
  readonly name: string
}

interface Workload {
  readonly expectedBody?: string
  readonly expectedHeader?: string
  readonly expectedJson?: unknown
  readonly layered?: boolean
  readonly makeRequest: () => Request
  readonly name: string
}

const BASE = 'http://localhost'
const JSON_PAYLOAD = '{"count":42,"hello":"world"}'

const staticRequest = (): Request => new Request(`${BASE}/`)
const idRequest = (): Request => new Request(`${BASE}/id/42?name=bun`)
// Fresh body stream per iteration: request bodies are single-use.
const jsonRequest = (): Request => new Request(`${BASE}/json`, {
  body: JSON_PAYLOAD,
  headers: { 'content-type': 'application/json' },
  method: 'POST',
})
const deepRequest = (): Request => new Request(`${BASE}/api/v1/users/42/posts/99`)
const layeredRequest = (): Request => new Request(`${BASE}/layered`)

const workloads: Workload[] = [
  {
    expectedBody: 'Hi',
    makeRequest: staticRequest,
    name: 'GET /',
  },
  {
    expectedBody: '42:bun',
    expectedHeader: 'benchmark',
    makeRequest: idRequest,
    name: 'GET /id/:id?name=bun',
  },
  {
    expectedJson: { count: 42, hello: 'world' },
    makeRequest: jsonRequest,
    name: 'POST /json',
  },
  {
    expectedBody: '42:99',
    makeRequest: deepRequest,
    name: 'GET /api/v1/users/:id/posts/:postId',
  },
  {
    expectedBody: 'Hi',
    layered: true,
    makeRequest: layeredRequest,
    name: 'GET /layered (2 middleware)',
  },
]

// --- @hypx/http -----------------------------------------------------------

const hypxApp = router()
  .get('/', () => text('Hi'))
  .get('/id/:id', handler(
    [
      path<{ id: string }>(),
      query<{ name: string }>(),
    ],
    ([p, q]) => text(`${p.id}:${q.name}`, {
      headers: { 'x-powered-by': 'benchmark' },
    }),
  ))
  .post('/json', handler(
    [
      jsonBody<{ count: number, hello: string }>(),
    ],
    ([body]) => json(body),
  ))
  .get('/api/v1/users/:id/posts/:postId', handler(
    [
      path<{ id: string, postId: string }>(),
    ],
    ([p]) => text(`${p.id}:${p.postId}`),
  ))

const hypxLayered = router()
  .get('/layered', () => text('Hi'))
  .layer((request, next): Promise<Response> | Response => next(request))
  .layer((request, next): Promise<Response> | Response => next(request))

// --- hono -----------------------------------------------------------------

const honoApp = new Hono()
  .get('/', c => c.text('Hi'))
  .get('/id/:id', c => c.text(`${c.req.param('id')}:${c.req.query('name')}`, 200, {
    'x-powered-by': 'benchmark',
  }))
  .post('/json', async (c) => {
    const body = await c.req.json()
    return c.json(body)
  })
  .get('/api/v1/users/:id/posts/:postId', c => c.text(`${c.req.param('id')}:${c.req.param('postId')}`))

const honoLayered = new Hono()
  .use('*', async (_c, next) => {
    await next()
  })
  .use('*', async (_c, next) => {
    await next()
  })
  .get('/layered', c => c.text('Hi'))

// --- elysia ---------------------------------------------------------------

const elysiaApp = new Elysia()
  .get('/', () => 'Hi')
  .get('/id/:id', ({ params, query }) => new Response(`${params.id}:${query.name}`, {
    headers: { 'x-powered-by': 'benchmark' },
  }))
  .post('/json', ({ body }) => body)
  .get('/api/v1/users/:id/posts/:postId', ({ params }) => `${params.id}:${params.postId}`)

// Elysia has no pass-through middleware in Hono's sense; `onBeforeHandle`
// hooks are its wrapping layer. Two hooks stand in for two middleware layers.
const elysiaLayered = new Elysia()
  .onBeforeHandle(() => {})
  .onBeforeHandle(() => {})
  .get('/layered', () => 'Hi')

// --- h3 -------------------------------------------------------------------

const h3App = new H3()
  .get('/', () => 'Hi')
  .get('/id/:id', (event) => {
    setHeader(event, 'x-powered-by', 'benchmark')
    const params = getRouterParams(event)
    const query = getQuery(event)
    return `${params.id}:${String(query.name)}`
  })
  .post('/json', async event => readBody(event))
  .get('/api/v1/users/:id/posts/:postId', (event) => {
    const params = getRouterParams(event)
    return `${params.id}:${params.postId}`
  })

const h3Layered = new H3()
  .use(async (_event, next) => {
    await next()
  })
  .use(async (_event, next) => {
    await next()
  })
  .get('/layered', () => 'Hi')

// --- rou3 -----------------------------------------------------------------

type Rou3Handler = (
  request: Request,
  params: Record<string, string>,
  url: URL,
) => Promise<Response> | Response

const createRou3Fetch = (): FetchFn => {
  const ctx = createRouter<Rou3Handler>()
  addRoute(ctx, 'GET', '/', () => new Response('Hi'))
  addRoute(ctx, 'GET', '/id/:id', (_request, params, url) => new Response(`${params.id}:${url.searchParams.get('name')}`, {
    headers: { 'x-powered-by': 'benchmark' },
  }))
  addRoute(ctx, 'POST', '/json', async (request) => {
    const body: unknown = await request.json()
    return Response.json(body)
  })
  addRoute(ctx, 'GET', '/api/v1/users/:id/posts/:postId', (_request, params) => new Response(`${params.id}:${params.postId}`))

  return async (request) => {
    const url = new URL(request.url)
    const matched = findRoute(ctx, request.method, url.pathname)
    if (matched === undefined)
      return new Response('Not Found', { status: 404 })
    return matched.data(request, matched.params ?? {}, url)
  }
}

const rou3Fetch = createRou3Fetch()

// --- frameworks -----------------------------------------------------------

const frameworks: Framework[] = [
  {
    fetch: (request): Promise<Response> | Response => hypxApp.fetch(request),
    layeredFetch: (request): Promise<Response> | Response => hypxLayered.fetch(request),
    name: '@hypx/http',
  },
  {
    fetch: (request): Promise<Response> | Response => honoApp.fetch(request),
    layeredFetch: (request): Promise<Response> | Response => honoLayered.fetch(request),
    name: 'hono',
  },
  {
    fetch: (request): Promise<Response> | Response => elysiaApp.fetch(request),
    layeredFetch: (request): Promise<Response> | Response => elysiaLayered.fetch(request),
    name: 'elysia',
  },
  {
    fetch: (request): Promise<Response> | Response => h3App.fetch(request),
    layeredFetch: (request): Promise<Response> | Response => h3Layered.fetch(request),
    name: 'h3',
  },
  {
    fetch: rou3Fetch,
    name: 'rou3',
  },
]

// --- correctness + bench --------------------------------------------------

const resolveFetch = (framework: Framework, workload: Workload): FetchFn | undefined =>
  workload.layered ? framework.layeredFetch : framework.fetch

const checkWorkload = async (framework: Framework, workload: Workload): Promise<void> => {
  const fetchFn = resolveFetch(framework, workload)
  if (fetchFn === undefined)
    return
  const res = await fetchFn(workload.makeRequest())
  const label = `${framework.name} ${workload.name}`
  assert.equal(res.status, 200, `${label} status`)
  if (workload.expectedJson !== undefined) {
    assert.ok(
      res.headers.get('content-type')?.includes('application/json'),
      `${label} content-type`,
    )
    assert.deepEqual(await res.json(), workload.expectedJson, `${label} body`)
  }
  else {
    assert.equal(await res.text(), workload.expectedBody, `${label} body`)
  }
  if (workload.expectedHeader !== undefined)
    assert.equal(res.headers.get('x-powered-by'), workload.expectedHeader, `${label} header`)
  process.stdout.write(`ok ${label}\n`)
}

const main = async (): Promise<void> => {
  for (const framework of frameworks) {
    for (const workload of workloads)
      await checkWorkload(framework, workload)
  }
  process.stdout.write('correctness: all workloads passed\n')

  boxplot(() => {
    summary(() => {
      for (const workload of workloads) {
        group(workload.name, () => {
          for (const framework of frameworks) {
            const fetchFn = workload.layered
              ? framework.layeredFetch
              : framework.fetch
            if (fetchFn === undefined)
              continue
            bench(framework.name, async () => {
              const res = await fetchFn(workload.makeRequest())
              await res.text()
            })
          }
        })
      }
    })
  })

  await run()
}

export const mainPromise = main()
