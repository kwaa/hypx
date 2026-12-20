// Real-port load benchmark, modeled after SaltyAom/bun-http-framework-benchmark:
// one server at a time on an ephemeral port (in-process under Bun, or a `node`
// child process for the Node track), correctness checks via fetch, then `oha`
// load against each of the three classic endpoints.
import assert from 'node:assert/strict'
import process from 'node:process'

import { spawn, spawnSync } from 'node:child_process'

import { Elysia } from 'elysia'
import { getQuery, getRouterParams, H3, readBody, setHeader } from 'h3'
import { Hono } from 'hono'

// Benchmarks measure the built output, not the sources.
/* eslint-disable antfu/no-import-dist */
import { serve as hypxServe } from '../dist/bun.js'
import { handler, json, jsonBody, path, query, router, text } from '../dist/index.js'
/* eslint-enable antfu/no-import-dist */

interface EndpointDef {
  readonly label: string
  readonly ohaArgs: readonly string[]
  readonly path: string
  readonly verify: (base: string) => Promise<void>
}

interface FrameworkDef {
  readonly name: string
  readonly start: () => Promise<ServerHandle> | ServerHandle
}

interface OhaSummary {
  readonly average: number
  readonly requestsPerSec: number
}

interface ServerHandle {
  readonly port: number
  readonly stop: (closeActiveConnections?: boolean) => Promise<void> | void
}

const JSON_BODY = '{"hello":"world"}'

const serveFetch = (fetchFn: (req: Request) => Promise<Response> | Response): ServerHandle => {
  const server = Bun.serve({ fetch: fetchFn, port: 0 })
  assert.ok(server.port !== undefined, 'Bun.serve did not bind a port')
  return {
    port: server.port,
    stop: async closeActive => server.stop(closeActive),
  }
}

const verifyText = async (
  base: string,
  pathAndQuery: string,
  expectedBody: string,
  expectedHeader?: string,
): Promise<void> => {
  const res = await fetch(`${base}${pathAndQuery}`)
  assert.equal(res.status, 200, `GET ${pathAndQuery} status`)
  assert.ok(
    res.headers.get('content-type')?.includes('text/plain'),
    `GET ${pathAndQuery} content-type`,
  )
  assert.equal(await res.text(), expectedBody, `GET ${pathAndQuery} body`)
  if (expectedHeader !== undefined)
    assert.equal(res.headers.get('x-powered-by'), expectedHeader, `GET ${pathAndQuery} header`)
}

const verifyJsonEcho = async (base: string): Promise<void> => {
  const res = await fetch(`${base}/json`, {
    body: JSON_BODY,
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
  assert.equal(res.status, 200, 'POST /json status')
  assert.ok(
    res.headers.get('content-type')?.includes('application/json'),
    'POST /json content-type',
  )
  assert.deepEqual(await res.json(), { hello: 'world' }, 'POST /json body')
}

const endpoints: EndpointDef[] = [
  {
    label: 'GET /',
    ohaArgs: [],
    path: '/',
    verify: async base => verifyText(base, '/', 'Hi'),
  },
  {
    label: 'GET /id/:id?name=bun',
    ohaArgs: [],
    path: '/id/123?name=bun',
    verify: async base => verifyText(base, '/id/123?name=bun', '123 bun', 'benchmark'),
  },
  {
    label: 'POST /json',
    ohaArgs: [
      '-m',
      'POST',
      '-T',
      'application/json',
      '-d',
      JSON_BODY,
    ],
    path: '/json',
    verify: verifyJsonEcho,
  },
]

// --- @hypx/http -----------------------------------------------------------

const hypxApp = router()
  .get('/', () => text('Hi'))
  .get('/id/:id', handler(
    [
      path<{ id: string }>(),
      query('name'),
    ],
    ([p, name]) => text(`${p.id} ${name ?? ''}`, {
      headers: { 'x-powered-by': 'benchmark' },
    }),
  ))
  .post('/json', handler(
    [
      jsonBody<{ hello: string }>(),
    ],
    ([body]) => json(body),
  ))

// --- elysia ---------------------------------------------------------------

const elysiaApp = new Elysia()
  .get('/', () => 'Hi')
  .get('/id/:id', ({ params, query }) => new Response(`${params.id} ${query.name}`, {
    headers: { 'x-powered-by': 'benchmark' },
  }))
  .post('/json', ({ body }) => body)

// --- hono -----------------------------------------------------------------

const honoApp = new Hono()
  .get('/', c => c.text('Hi'))
  .get('/id/:id', c => c.text(`${c.req.param('id')} ${c.req.query('name')}`, 200, {
    'x-powered-by': 'benchmark',
  }))
  .post('/json', async (c) => {
    const body = await c.req.json()
    return c.json(body)
  })

// --- h3 -------------------------------------------------------------------

const h3App = new H3()
  .get('/', () => 'Hi')
  .get('/id/:id', (event) => {
    setHeader(event, 'x-powered-by', 'benchmark')
    const params = getRouterParams(event)
    const query = getQuery(event)
    return `${params.id} ${String(query.name)}`
  })
  .post('/json', async event => readBody(event))

const spawnNodeServer = async (scriptPath: string, target?: string): Promise<ServerHandle> =>
  new Promise((resolve, reject) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Bench child process spawns local node runtime
    const child = spawn('node', target === undefined
      ? [scriptPath]
      : [scriptPath, target], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.once('error', reject)
    child.stdout.setEncoding('utf8')
    child.stdout.once('data', (chunk: string) => {
      const port = Number.parseInt(chunk.trim(), 10)
      if (!Number.isInteger(port) || port <= 0) {
        child.kill()
        reject(new Error(`Invalid port from ${scriptPath}: ${chunk}`))
        return
      }
      resolve({
        port,
        stop: () => {
          child.kill()
        },
      })
    })
    child.once('exit', (code) => {
      if (code === null || code === 0)
        return
      reject(new Error(`${scriptPath} exited ${code}: ${stderr.trim()}`))
    })
  })

const frameworks: FrameworkDef[] = [
  {
    name: '@hypx/http/bun',
    start: () => {
      const server = hypxServe(hypxApp, { port: 0 })
      assert.ok(server.port !== undefined, 'hypxServe did not bind a port')
      return {
        port: server.port,
        stop: async closeActive => server.stop(closeActive),
      }
    },
  },
  {
    name: '@hypx/http (fetch)',
    start: () => serveFetch(hypxApp.fetch),
  },
  {
    name: 'elysia (bun)',
    start: () => serveFetch(elysiaApp.fetch),
  },
  {
    name: 'hono (bun)',
    start: () => serveFetch(honoApp.fetch),
  },
  {
    name: 'h3 (bun)',
    start: () => serveFetch(h3App.fetch.bind(h3App)),
  },
  {
    name: '@hypx/http/node',
    start: async () => spawnNodeServer('bench/node-server.mjs', 'hypx'),
  },
  {
    name: 'elysia (node)',
    start: async () => spawnNodeServer('bench/node-server.mjs', 'elysia'),
  },
  {
    name: 'hono (node)',
    start: async () => spawnNodeServer('bench/node-server.mjs', 'hono'),
  },
  {
    name: 'h3 (node)',
    start: async () => spawnNodeServer('bench/node-server.mjs', 'h3'),
  },
  {
    name: 'uWebSockets.js (node)',
    start: async () => spawnNodeServer('bench/uws-server.mjs'),
  },
]

// --- oha ------------------------------------------------------------------

// Resolve `oha` once up front so `nix develop` is not re-evaluated per endpoint.
const resolveOhaCommand = (): readonly string[] => {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- bench-only tool lookup by design
  if (spawnSync('oha', ['--version']).status === 0)
    return ['oha']
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- bench-only tool lookup by design
  const resolved = spawnSync('nix', ['develop', '--command', 'which', 'oha'], { encoding: 'utf8' })
  const binPath = resolved.stdout.trim()
  if (resolved.status === 0 && binPath.length > 0)
    return [binPath]
  return ['nix', 'develop', '--command', 'oha']
}

const ohaCommand: readonly string[] = resolveOhaCommand()

const runOha = async (url: string, extraArgs: readonly string[]): Promise<OhaSummary> => {
  const args = [
    ...ohaCommand.slice(1),
    '-c',
    '64',
    '-z',
    '3s',
    '--no-tui',
    '--output-format',
    'json',
    ...extraArgs,
    url,
  ]
  return new Promise((resolve, reject) => {
    const child = spawn(ohaCommand[0], args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.once('error', reject)
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`oha exited ${code}: ${stderr.trim()}`))
        return
      }
      try {
        const parsed = JSON.parse(stdout) as {
          readonly summary?: {
            readonly average?: unknown
            readonly requestsPerSec?: unknown
            readonly successRate?: unknown
          }
        }
        const summary = parsed.summary
        assert.ok(summary !== undefined, 'oha output missing summary')
        assert.equal(typeof summary.requestsPerSec, 'number', 'oha summary.requestsPerSec missing')
        assert.equal(typeof summary.average, 'number', 'oha summary.average missing')
        assert.equal(summary.successRate, 1, `oha had failed responses: successRate=${String(summary.successRate)}`)
        resolve({
          average: summary.average as number,
          requestsPerSec: summary.requestsPerSec as number,
        })
      }
      catch (error) {
        reject(new Error(`failed to parse oha output: ${stdout.slice(0, 500)}`, { cause: error }))
      }
    })
  })
}

// --- main -----------------------------------------------------------------

const main = async (): Promise<void> => {
  process.stdout.write(`oha command: ${ohaCommand.join(' ')}\n`)
  const results = new Map<string, Map<string, OhaSummary>>()

  for (const framework of frameworks) {
    const server = await framework.start()
    const base = `http://127.0.0.1:${server.port}`
    try {
      for (const endpoint of endpoints) {
        await endpoint.verify(base)
        process.stdout.write(`ok ${framework.name} ${endpoint.label}\n`)
      }

      const perFramework = new Map<string, OhaSummary>()
      for (const endpoint of endpoints) {
        const summary = await runOha(`${base}${endpoint.path}`, endpoint.ohaArgs)
        perFramework.set(endpoint.label, summary)
        process.stdout.write(
          `${framework.name} ${endpoint.label}: ${summary.requestsPerSec.toFixed(2)} req/s, avg ${(summary.average * 1000).toFixed(2)} ms\n`,
        )
      }
      results.set(framework.name, perFramework)
    }
    finally {
      await server.stop(true)
    }
  }

  const header = `| Framework | ${endpoints.map(e => `${e.label} (req/s)`).join(' | ')} |`
  const dividerCells = [
    '---',
    ...endpoints.map(() => '---:'),
  ]
  const divider = `| ${dividerCells.join(' | ')} |`
  const lines = frameworks.map((framework) => {
    const perFramework = results.get(framework.name)
    const cells = endpoints.map((endpoint) => {
      const summary = perFramework?.get(endpoint.label)
      return summary === undefined
        ? '-'
        : summary.requestsPerSec.toFixed(2)
    })
    return `| ${framework.name} | ${cells.join(' | ')} |`
  })
  process.stdout.write(`\n${[header, divider, ...lines].join('\n')}\n`)
}

export const mainPromise = main()
