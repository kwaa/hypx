import type {
  ExtractionContext,
  Extractor,
  ExtractOutputs,
  ExtractState,
} from './extractors.js'
import type { RadixRouter } from './radix.js'
import type { IntoResponse, MaybePromise } from './response.js'

import { Rejection } from './extractors.js'
import { NullProtoObj } from './null-proto.js'
import { createRadixRouter, isDynamicPath, isWildcardPath, joinPath, slicePath } from './radix.js'
import { status, toResponse } from './response.js'

export type {
  ExtensionKey,
  ExtractionContext,
  Extractor,
  ExtractOutputs,
  ExtractState,
  StandardSchemaV1,
} from './extractors.js'
export {
  createExtension,
  extension,
  getExtension,
  headers,
  jsonBody,
  path,
  query,
  Rejection,
  req,
  setExtension,
  state,
  textBody,
} from './extractors.js'
export type { IntoResponse, MaybePromise } from './response.js'
export { html, json, redirect, status, text } from './response.js'

export interface CompiledHandler<S = never> {
  readonly __hypxHandler: true
  readonly run: (req: Request, params: Record<string, string>, state: S) => MaybePromise<Response>
}

export interface CompiledRouteEntry {
  readonly dispatch: DispatchFn
  readonly isWildcard: boolean
  readonly method: HttpMethod
  readonly path: string
  readonly staticResponse?: Response
}

export type DispatchFn = (req: Request, params: Record<string, string>) => MaybePromise<Response>

export type HttpMethod = 'ALL' | 'DELETE' | 'GET' | 'HEAD' | 'OPTIONS' | 'PATCH' | 'POST' | 'PUT'

export type Layer = (req: Request, next: Next) => MaybePromise<Response>

export interface MethodRouter<S = never> {
  readonly all: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
  readonly delete: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
  readonly entries: readonly { readonly handler: RouteHandler<S>, readonly method: HttpMethod }[]
  readonly get: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
  readonly head: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
  readonly options: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
  readonly patch: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
  readonly post: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
  readonly put: <S2 = never>(h: RouteHandler<S2>) => MethodRouter<S | S2>
}

export type Next = (req: Request) => MaybePromise<Response>

export type RawHandler<S = never> = (
  req: Request,
  ctx: ExtractionContext<S>,
) => MaybePromise<IntoResponse>

export type RouteHandler<S = never> = CompiledHandler<S> | RawHandler<S> | Response

export interface Router<S = never> {
  readonly all: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly compileRoutes: () => readonly CompiledRouteEntry[]
  readonly delete: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly fallback: (h: RouteHandler<S>) => Router<S>
  readonly fetch: (req: Request) => MaybePromise<Response>
  readonly get: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly head: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly layer: (mw: Layer) => Router<S>
  readonly merge: <S2>(other: Router<S2>) => Router<S | S2>
  readonly nest: <S2>(prefix: string, sub: Router<S2>) => Router<S | S2>
  readonly options: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly patch: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly post: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly put: <S2 = never>(path: string, h: RouteHandler<S2>) => Router<S | S2>
  readonly route: <S2 = never>(path: string, methods: MethodRouter<S2>) => Router<S | S2>
  readonly routeLayer: (mw: Layer) => Router<S>
  readonly routes: readonly StoredRoute<S>[]
  readonly withState: (appState: S) => Router<never>
}

interface StoredRoute<S> {
  readonly handler: RouteHandler<S>
  readonly layers: readonly Layer[]
  readonly method: HttpMethod
  readonly path: string
}

const EMPTY_PARAMS: Record<string, string> = Object.freeze(new NullProtoObj<Record<string, string>>())

const handleError = (err: unknown): Response => {
  if (err instanceof Rejection)
    return err.toResponse()
  throw err
}

/* eslint-disable ts/promise-function-async -- Sync fast path avoids allocating Promises for synchronous handlers */
const finishResponse = (value: MaybePromise<IntoResponse>): MaybePromise<Response> =>
  value instanceof Promise
    ? value.then(toResponse, handleError)
    : toResponse(value)

const isCompiledHandler = <S>(h: RouteHandler<S>): h is CompiledHandler<S> =>
  typeof h === 'object' && '__hypxHandler' in h

const runExtractorsAsync = async <
  const E extends readonly Extractor<unknown, never>[],
  S,
>(
  extractors: E,
  ctx: ExtractionContext<S>,
  values: unknown[],
  startIndex: number,
  firstPromise: Promise<unknown>,
  fn: (extracted: ExtractOutputs<E>) => MaybePromise<IntoResponse>,
): Promise<Response> => {
  try {
    values[startIndex] = await firstPromise
    for (let i = startIndex + 1; i < extractors.length; i++)
      values[i] = await extractors[i].extract(ctx as ExtractionContext<never>)
    const out = await fn(values as ExtractOutputs<E>)
    return toResponse(out)
  }
  catch (err) {
    return handleError(err)
  }
}

export const handler = <const E extends readonly Extractor<unknown, never>[]>(
  extractors: E,
  fn: (extracted: ExtractOutputs<E>) => MaybePromise<IntoResponse>,
): CompiledHandler<ExtractState<E>> => {
  const len = extractors.length
  if (len === 1) {
    const e0 = extractors[0].extract
    return {
      __hypxHandler: true,
      run: (request, params, appState) => {
        const ctx: ExtractionContext<ExtractState<E>> = { params, req: request, state: appState }
        try {
          const r0 = e0(ctx as ExtractionContext<never>)
          return r0 instanceof Promise
            ? runExtractorsAsync(extractors, ctx, [undefined], 0, r0, fn)
            : finishResponse(fn([r0] as ExtractOutputs<E>))
        }
        catch (err) {
          return handleError(err)
        }
      },
    }
  }
  return {
    __hypxHandler: true,
    run: (request, params, appState) => {
      const ctx: ExtractionContext<ExtractState<E>> = { params, req: request, state: appState }
      const values: unknown[] = []
      try {
        for (let i = 0; i < len; i++) {
          const result = extractors[i].extract(ctx as ExtractionContext<never>)
          if (result instanceof Promise)
            return runExtractorsAsync(extractors, ctx, values, i, result, fn)
          values[i] = result
        }
        return finishResponse(fn(values as ExtractOutputs<E>))
      }
      catch (err) {
        return handleError(err)
      }
    },
  }
}

const createMethodRouter = <S>(
  entries: readonly { readonly handler: RouteHandler<S>, readonly method: HttpMethod }[],
): MethodRouter<S> => {
  const add = <S2 = S>(method: HttpMethod, h: RouteHandler<S2>): MethodRouter<S | S2> =>
    createMethodRouter<S | S2>([
      ...(entries as readonly { readonly handler: RouteHandler<S | S2>, readonly method: HttpMethod }[]),
      { handler: h as RouteHandler<S | S2>, method },
    ])

  return {
    all: h => add('ALL', h),
    delete: h => add('DELETE', h),
    entries,
    get: h => add('GET', h),
    head: h => add('HEAD', h),
    options: h => add('OPTIONS', h),
    patch: h => add('PATCH', h),
    post: h => add('POST', h),
    put: h => add('PUT', h),
  }
}

const methodHelper = (method: HttpMethod) =>
  <S = never>(h: RouteHandler<S>): MethodRouter<S> =>
    createMethodRouter([
      { handler: h, method },
    ])

export const get = methodHelper('GET')
export const post = methodHelper('POST')
export const put = methodHelper('PUT')
export const del = methodHelper('DELETE')
export const patch = methodHelper('PATCH')
export const head = methodHelper('HEAD')
export const options = methodHelper('OPTIONS')
export const all = methodHelper('ALL')

const wrapHandler = <S>(h: RouteHandler<S>, appState: S): DispatchFn => {
  if (h instanceof Response)
    return () => h.clone()

  if (isCompiledHandler(h))
    return (request, params) => h.run(request, params, appState)

  if (h.length <= 1) {
    const simple = h as (req: Request) => MaybePromise<IntoResponse>
    return (request) => {
      try {
        return finishResponse(simple(request))
      }
      catch (err) {
        return handleError(err)
      }
    }
  }

  return (request, params) => {
    try {
      return finishResponse(h(request, { params, req: request, state: appState }))
    }
    catch (err) {
      return handleError(err)
    }
  }
}

const applyLayers = (dispatch: DispatchFn, layers: readonly Layer[], isStatic: boolean): DispatchFn => {
  if (layers.length === 0)
    return dispatch
  if (isStatic) {
    let nextFn: Next = req => dispatch(req, EMPTY_PARAMS)
    for (let i = layers.length - 1; i >= 0; i--) {
      const mw = layers[i]
      const next = nextFn
      nextFn = req => mw(req, next)
    }
    const compiled = nextFn
    return req => compiled(req)
  }
  return (request, params) => {
    let index = 0
    const next: Next = (currentReq) => {
      if (index < layers.length) {
        const mw = layers[index++]
        return mw(currentReq, next)
      }
      return dispatch(currentReq, params)
    }
    return next(request)
  }
}
/* eslint-enable ts/promise-function-async */

const defaultNotFound = (): Response => status(404, 'Not Found')

const createRouter = <S>(
  storedRoutes: readonly StoredRoute<S>[],
  appState: S,
  fallbackHandler?: RouteHandler<S>,
  fallbackLayers: readonly Layer[] = [],
): Router<S> => {
  let compiledTree: RadixRouter<DispatchFn> | undefined
  let compiledList: readonly CompiledRouteEntry[] | undefined
  let compiledFallback: DispatchFn | undefined

  const ensureCompiled = (): RadixRouter<DispatchFn> => {
    if (compiledTree !== undefined)
      return compiledTree

    const tree = createRadixRouter<DispatchFn>()
    const list: CompiledRouteEntry[] = []
    for (const r of storedRoutes) {
      const dispatch = applyLayers(wrapHandler(r.handler, appState), r.layers, !isDynamicPath(r.path))
      tree.add(r.method, r.path, dispatch)
      list.push({
        dispatch,
        isWildcard: isWildcardPath(r.path),
        method: r.method,
        path: r.path,
        staticResponse: r.handler instanceof Response && r.layers.length === 0
          ? r.handler
          : undefined,
      })
    }
    const baseFallback = fallbackHandler === undefined
      ? defaultNotFound
      : wrapHandler(fallbackHandler, appState)
    compiledFallback = applyLayers(baseFallback, fallbackLayers, true)
    compiledList = list
    compiledTree = tree
    return tree
  }

  const addRoute = <S2 = S>(
    method: HttpMethod,
    routePath: string,
    h: RouteHandler<S2>,
  ): Router<S | S2> =>
    createRouter<S | S2>(
      [
        ...(storedRoutes as readonly StoredRoute<S | S2>[]),
        {
          handler: h as RouteHandler<S | S2>,
          layers: [],
          method,
          path: routePath,
        },
      ],
      appState,
      fallbackHandler as RouteHandler<S | S2> | undefined,
      fallbackLayers,
    )

  const fetch = (request: Request): MaybePromise<Response> => {
    const tree = compiledTree ?? ensureCompiled()
    const pathname = slicePath(request.url)
    const staticHit = tree.matchStatic(request.method, pathname)
    if (staticHit !== undefined)
      return staticHit(request, EMPTY_PARAMS)

    const dynamicHit = tree.match(request.method, pathname)
    if (dynamicHit !== undefined)
      return dynamicHit.handler(request, dynamicHit.params)

    return compiledFallback!(request, EMPTY_PARAMS)
  }

  const prependLayer = (mw: Layer, includeFallback: boolean): Router<S> =>
    createRouter(
      storedRoutes.map(r => ({
        ...r,
        layers: [mw, ...r.layers],
      })),
      appState,
      fallbackHandler,
      includeFallback
        ? [mw, ...fallbackLayers]
        : fallbackLayers,
    )

  return {
    all: (p, h) => addRoute('ALL', p, h),
    compileRoutes: () => {
      ensureCompiled()
      return compiledList!
    },
    delete: (p, h) => addRoute('DELETE', p, h),
    fallback: h => createRouter(storedRoutes, appState, h, fallbackLayers),
    fetch,
    get: (p, h) => addRoute('GET', p, h),
    head: (p, h) => addRoute('HEAD', p, h),
    layer: mw => prependLayer(mw, true),
    merge: <S2>(other: Router<S2>) => createRouter<S | S2>(
      [
        ...(storedRoutes as readonly StoredRoute<S | S2>[]),
        ...(other.routes as readonly StoredRoute<S | S2>[]),
      ],
      appState,
      fallbackHandler as RouteHandler<S | S2> | undefined,
      fallbackLayers,
    ),
    nest: <S2>(prefix: string, sub: Router<S2>) => createRouter<S | S2>(
      [
        ...(storedRoutes as readonly StoredRoute<S | S2>[]),
        ...(sub.routes as readonly StoredRoute<S | S2>[]).map(r => ({
          ...r,
          path: joinPath(prefix, r.path),
        })),
      ],
      appState,
      fallbackHandler as RouteHandler<S | S2> | undefined,
      fallbackLayers,
    ),
    options: (p, h) => addRoute('OPTIONS', p, h),
    patch: (p, h) => addRoute('PATCH', p, h),
    post: (p, h) => addRoute('POST', p, h),
    put: (p, h) => addRoute('PUT', p, h),
    route: <S2 = S>(routePath: string, methods: MethodRouter<S2>) => createRouter<S | S2>(
      [
        ...(storedRoutes as readonly StoredRoute<S | S2>[]),
        ...methods.entries.map(e => ({
          handler: e.handler as RouteHandler<S | S2>,
          layers: [] as readonly Layer[],
          method: e.method,
          path: routePath,
        })),
      ],
      appState,
      fallbackHandler as RouteHandler<S | S2> | undefined,
      fallbackLayers,
    ),
    routeLayer: mw => prependLayer(mw, false),
    routes: storedRoutes,
    withState: (nextState) => {
      const bindHandler = (h: RouteHandler<S>): CompiledHandler<never> => {
        const dispatch = wrapHandler(h, nextState)
        return {
          __hypxHandler: true,
          run: async (request, params) => dispatch(request, params),
        }
      }
      return createRouter<never>(
        storedRoutes.map(r => ({
          ...r,
          handler: bindHandler(r.handler),
        })),
        undefined as never,
        fallbackHandler === undefined
          ? undefined
          : bindHandler(fallbackHandler),
        fallbackLayers,
      )
    },
  }
}

export const router = <S = never>(): Router<S> =>
  createRouter<S>([], undefined as S)
