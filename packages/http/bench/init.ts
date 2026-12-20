// Framework initialization cost (route registration), modeled on the
// predecessor lemmih frameworks-init bench. Excludes module import.
import { Elysia } from 'elysia'
import { Hono } from 'hono'
import { bench, run, summary } from 'mitata'

// Benchmarks measure the built output, not the sources.
/* eslint-disable antfu/no-import-dist */
import { toBunServe } from '../dist/bun.js'
import { handler, json, jsonBody, router, text } from '../dist/index.js'
/* eslint-enable antfu/no-import-dist */

const hypx = () =>
  router()
    .get('/', () => text('Hi'))
    .post('/json', handler([
      jsonBody(),
    ], ([body]) => json(body)))
    .get('/id/:id', (_req, ctx) => text(`${ctx.params.id} ${new URL(_req.url).searchParams.get('name')}`))
    .fetch

const hypxBun = () => toBunServe(router()
  .get('/', () => text('Hi'))
  .post('/json', handler([
    jsonBody(),
  ], ([body]) => json(body)))
  .get('/id/:id', (_req, ctx) => text(`${ctx.params.id} ${new URL(_req.url).searchParams.get('name')}`)))

const hono = () =>
  new Hono()
    .get('/', c => c.text('Hi'))
    .post('/json', async c => c.json(await c.req.json()))
    .get('/id/:id', (c) => {
      c.header('x-powered-by', 'benchmark')
      return c.text(`${c.req.param('id')} ${c.req.query('name')}`)
    })
    .fetch

const elysia = () =>
  new Elysia()
    .get('/', () => 'Hi')
    .post('/json', ({ body }) => body)
    .get('/id/:id', ({ params, query, set }) => {
      set.headers['x-powered-by'] = 'benchmark'
      return `${params.id} ${query.name}`
    })
    .fetch

const main = async (): Promise<void> => {
  summary(() => {
    bench('@hypx/http', hypx)
    bench('@hypx/http (bun routes)', hypxBun)
    bench('hono', hono)
    bench('elysia', elysia)
  })

  await run()
}

export const mainPromise = main()
