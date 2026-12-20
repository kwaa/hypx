// True cold start: fresh subprocess per sample, measuring spawn -> first
// response handled in-process (runtime boot + import + app init + first fetch).
// Usage: tsx bench/coldstart.ts [bun|node] [iterations]
// Child mode: bench/coldstart.ts --child <framework>
import type { Buffer } from 'node:buffer'

import process from 'node:process'

import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

type Handler = (req: Request) => Promise<Response> | Response

const frameworks = ['hypx', 'hono', 'elysia'] as const

const runChild = async (name: string): Promise<void> => {
  const startedAt = performance.now()
  let handle: Handler
  if (name === 'hypx') {
    const { handler, json, jsonBody, router, text } = await import('../dist/index.js')
    handle = router()
      .get('/', () => text('Hi'))
      .post('/json', handler([
        jsonBody(),
      ], ([body]) => json(body)))
      .get('/id/:id', (_req, ctx) => text(`${ctx.params.id} ${new URL(_req.url).searchParams.get('name')}`))
      .fetch
  }
  else if (name === 'hono') {
    const { Hono } = await import('hono')
    handle = new Hono()
      .get('/', c => c.text('Hi'))
      .post('/json', async c => c.json(await c.req.json()))
      .get('/id/:id', (c) => {
        c.header('x-powered-by', 'benchmark')
        return c.text(`${c.req.param('id')} ${c.req.query('name')}`)
      })
      .fetch
  }
  else {
    const { Elysia } = await import('elysia')
    handle = new Elysia()
      .get('/', () => 'Hi')
      .post('/json', ({ body }) => body)
      .get('/id/:id', ({ params, query, set }) => {
        set.headers['x-powered-by'] = 'benchmark'
        return `${params.id} ${query.name}`
      })
      .fetch
  }
  const res = await handle(new Request('http://localhost/id/42?name=bun'))
  await res.text()
  process.stdout.write(`READY ${Math.round(performance.now() - startedAt)}\n`)
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

const runParent = async (): Promise<void> => {
  const runtime = process.argv[2] ?? 'bun'
  const iterations = Number.parseInt(process.argv[3] ?? '15', 10)
  const binary = runtime === 'bun'
    ? 'bun'
    : process.execPath
  const scriptPath = fileURLToPath(import.meta.url)
  const packageDir = dirname(dirname(scriptPath))

  for (const name of frameworks) {
    const wallTimes: number[] = []
    const innerTimes: number[] = []
    for (let i = 0; i < iterations; i++) {
      const startedAt = performance.now()
      const args = runtime === 'bun'
        ? [scriptPath, '--child', name]
        : [
            '--import',
            'tsx',
            scriptPath,
            '--child',
            name,
          ]
      const output = await new Promise<string>((resolve, reject) => {
        const child = spawn(binary, args, {
          cwd: packageDir,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (chunk: Buffer) => {
          stdout += String(chunk)
        })
        child.stderr.on('data', (chunk: Buffer) => {
          stderr += String(chunk)
        })
        child.on('error', reject)
        child.on('close', (code) => {
          if (code !== 0)
            reject(new Error(`${name} child failed (${code}): ${stderr.slice(0, 400)}`))
          else
            resolve(stdout)
        })
      })
      wallTimes.push(performance.now() - startedAt)
      const match = /READY (\d+)/.exec(output)
      if (match)
        innerTimes.push(Number.parseInt(match[1], 10))
    }
    process.stdout.write(`${name}: spawn-to-first-response median=${median(wallTimes).toFixed(1)}ms min=${Math.min(...wallTimes).toFixed(1)}ms in-process median=${median(innerTimes)}ms min=${Math.min(...innerTimes)}ms (n=${iterations}, ${runtime})\n`)
  }
}

const main = async (): Promise<void> => {
  if (process.argv[2] === '--child')
    await runChild(process.argv[3] ?? '')
  else
    await runParent()
}

export const mainPromise = main()
