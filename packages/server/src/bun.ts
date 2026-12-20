import type { MaybePromise, Router } from './index.js'

import { NullProtoObj } from './null-proto.js'

export type BunRouteHandler = ((req: Request & { readonly params: Record<string, string> }) => MaybePromise<Response>) | Response

export type BunRoutesTable = Record<string, Record<string, BunRouteHandler> | Response>

export interface BunServeConfig {
  readonly fetch: (req: Request) => MaybePromise<Response>
  readonly routes: BunRoutesTable
}

export interface BunServeOptions {
  readonly hostname?: string
  readonly port?: number
  readonly reusePort?: boolean
}

export interface BunServerLike {
  readonly port?: number
  stop: (closeActiveConnections?: boolean) => Promise<void> | void
}

const EMPTY_PARAMS: Record<string, string> = Object.freeze(new NullProtoObj<Record<string, string>>())

const toBunPath = (routePath: string): string =>
  routePath.includes('{')
    ? routePath.replaceAll(/\{([^{}*]+)\}/g, ':$1')
    : routePath

/**
 * Compiles a `@hypx/server` router into Bun's native `Bun.serve({ routes, fetch })` config.
 * Static and `:param` / `{param}` routes execute directly through Bun's native Zig router and `req.params`;
 * wildcards, `ALL` routes, and 404 fallbacks delegate to `app.fetch`.
 */
export const toBunServe = <S>(app: Router<S>): BunServeConfig => {
  const routes: BunRoutesTable = new NullProtoObj<BunRoutesTable>()
  const compiled = app.compileRoutes()
  const pathCount = new Map<string, number>()

  for (const entry of compiled) {
    if (entry.isWildcard || entry.method === 'ALL')
      continue
    const bunPath = toBunPath(entry.path)
    pathCount.set(bunPath, (pathCount.get(bunPath) ?? 0) + 1)
  }

  for (const entry of compiled) {
    if (entry.isWildcard || entry.method === 'ALL')
      continue
    const bunPath = toBunPath(entry.path)
    if (entry.staticResponse !== undefined && entry.method === 'GET' && pathCount.get(bunPath) === 1) {
      routes[bunPath] = entry.staticResponse
      continue
    }
    const existing = Object.hasOwn(routes, bunPath)
      ? routes[bunPath]
      : undefined
    const methodTable: Record<string, BunRouteHandler> = existing === undefined || existing instanceof Response
      ? new NullProtoObj<Record<string, BunRouteHandler>>()
      : existing
    routes[bunPath] = methodTable
    if (entry.staticResponse !== undefined) {
      methodTable[entry.method] = entry.staticResponse
      continue
    }
    const dispatch = entry.dispatch
    // eslint-disable-next-line ts/promise-function-async -- Sync fast path avoids Promise allocation on Bun native routes
    methodTable[entry.method] = (req: Request & { readonly params: Record<string, string> }) =>
      dispatch(req, req.params ?? EMPTY_PARAMS)
  }

  return {
    fetch: app.fetch,
    routes,
  }
}

interface BunServeImpl {
  serve: (options: BunServeConfig & BunServeOptions) => BunServerLike
}

export const serve = <S>(app: Router<S>, options?: BunServeOptions): BunServerLike => {
  const bun = (globalThis as { Bun?: BunServeImpl }).Bun
  if (bun === undefined)
    throw new Error('@hypx/server/bun requires the Bun runtime')
  return bun.serve({
    ...options,
    ...toBunServe(app),
  })
}
