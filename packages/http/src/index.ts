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

export type ErrorHandler = (err: unknown, req: Request) => MaybePromise<Response>

export type ExtractPathParams<P extends string>
  = string extends P
    ? Record<string, string>
    : [ExtractParamNames<P>] extends [never]
        ? Record<string, string>
        : Record<ExtractParamNames<P>, string>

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

export type RawHandler<
  S = never,
  P extends Record<string, string> = Record<string, string>,
> = (
  req: Request,
  ctx: ExtractionContext<S, P>,
) => MaybePromise<IntoResponse>

export type RouteHandler<
  S = never,
  P extends Record<string, string> = Record<string, string>,
> = CompiledHandler<S> | RawHandler<S, P> | Response

export interface Router<S = never> {
  readonly all: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly compileRoutes: () => readonly CompiledRouteEntry[]
  readonly delete: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly fallback: (h: RouteHandler<S>) => Router<S>
  readonly fetch: (req: Request) => MaybePromise<Response>
  readonly get: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly head: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly layer: (mw: Layer) => Router<S>
  readonly merge: <S2>(other: Router<S2>) => Router<S | S2>
  readonly nest: <S2>(prefix: string, sub: Router<S2>) => Router<S | S2>
  readonly onError: (handler: ErrorHandler) => Router<S>
  readonly options: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly patch: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly post: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly put: <const P extends string, S2 = never>(path: P, h: RouteHandler<S2, ExtractPathParams<P>>) => Router<S | S2>
  readonly route: <S2 = never>(path: string, methods: MethodRouter<S2>) => Router<S | S2>
  readonly routeLayer: (mw: Layer) => Router<S>
  readonly routes: readonly StoredRoute<S>[]
  readonly withState: (appState: S) => Router<never>
}

type ExtractParamNames<P extends string>
  = P extends `${string}/:${infer Name}/${infer Rest}` ? ExtractParamNames<`/${Rest}`> | Name
    : P extends `${string}/:${infer Name}` ? Name
      : P extends `${string}/*${infer Name}` ? Name
        : P extends `${string}/{*${infer Name}}` ? Name
          : P extends `${string}/{${infer Name}}/${infer Rest}` ? ExtractParamNames<`/${Rest}`> | Name
            : P extends `${string}/{${infer Name}}` ? Name
              : never

interface StoredRoute<S> {
  readonly handler: RouteHandler<S>
  readonly layers: readonly Layer[]
  readonly method: HttpMethod
  readonly path: string
}

const EMPTY_PARAMS: Record<string, string> = Object.freeze(new NullProtoObj<Record<string, string>>())

const ROUTER_INTERNAL = Symbol('hypx.http.routerInternal')

// Short keys keep the size-budgeted entry small: e=errorHandler, f=fallbackHandler, g=globalLayers
interface RouterInternal {
  readonly e?: ErrorHandler
  readonly f?: RouteHandler<never>
  readonly g: readonly Layer[]
}

type RouterWithInternal<S> = Router<S> & {
  readonly [ROUTER_INTERNAL]?: RouterInternal
}

const getInternal = <S>(router: Router<S>): RouterInternal | undefined =>
  (router as RouterWithInternal<S>)[ROUTER_INTERNAL]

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
  const e0 = len === 1
    ? extractors[0].extract
    : undefined
  return {
    __hypxHandler: true,
    run: (request, params, appState) => {
      const ctx: ExtractionContext<ExtractState<E>> = { params, req: request, state: appState }
      try {
        if (e0 !== undefined) {
          const r0 = e0(ctx as ExtractionContext<never>)
          return r0 instanceof Promise
            ? runExtractorsAsync(extractors, ctx, [undefined], 0, r0, fn)
            : finishResponse(fn([r0] as ExtractOutputs<E>))
        }
        const values: unknown[] = []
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

  return (request, params) => {
    try {
      const out = h.length <= 1
        ? (h as (req: Request) => MaybePromise<IntoResponse>)(request)
        : h(request, { params, req: request, state: appState })
      return finishResponse(out)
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

const wrapErrorHandler = (dispatch: DispatchFn, errorHandler?: ErrorHandler): DispatchFn => {
  if (errorHandler === undefined)
    return dispatch
  const handle = (err: unknown, request: Request): MaybePromise<Response> =>
    finishResponse(errorHandler(err, request))
  return (request, params) => {
    try {
      const result = dispatch(request, params)
      return result instanceof Promise
        ? result.catch(err => handle(err, request))
        : result
    }
    catch (err) {
      return handle(err, request)
    }
  }
}
/* eslint-enable ts/promise-function-async */

const defaultNotFound = (): Response => status(404, 'Not Found')

const stripBody = (res: Response): Response =>
  new Response(null, res)

const createRouter = <S>(
  storedRoutes: readonly StoredRoute<S>[],
  appState: S,
  fallbackHandler?: RouteHandler<S>,
  globalLayers: readonly Layer[] = [],
  errorHandler?: ErrorHandler,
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
      const combinedLayers = globalLayers.length === 0
        ? r.layers
        : [
            ...globalLayers,
            ...r.layers,
          ]
      const dispatch = wrapErrorHandler(
        applyLayers(wrapHandler(r.handler, appState), combinedLayers, !isDynamicPath(r.path)),
        errorHandler,
      )
      tree.add(r.method, r.path, dispatch)
      list.push({
        dispatch,
        isWildcard: isWildcardPath(r.path),
        method: r.method,
        path: r.path,
        staticResponse: r.handler instanceof Response && combinedLayers.length === 0 && errorHandler === undefined
          ? r.handler
          : undefined,
      })
    }
    const baseFallback: DispatchFn = fallbackHandler === undefined
      ? (request) => {
          const allowed = tree.allowedMethods(slicePath(request.url))
          if (allowed.length > 0) {
            if (allowed.includes('GET') && !allowed.includes('HEAD'))
              allowed.push('HEAD')
            return status(405, 'Method Not Allowed', {
              headers: {
                allow: allowed.join(', '),
              },
            })
          }
          return defaultNotFound()
        }
      : wrapHandler(fallbackHandler, appState)
    compiledFallback = wrapErrorHandler(
      applyLayers(baseFallback, globalLayers, true),
      errorHandler,
    )
    compiledList = list
    compiledTree = tree
    return tree
  }

  const addRoute = <P extends string, S2 = S>(
    method: HttpMethod,
    routePath: P,
    h: RouteHandler<S2, ExtractPathParams<P>>,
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
      globalLayers,
      errorHandler,
    )

  const fetch = (request: Request): MaybePromise<Response> => {
    const tree = compiledTree ?? ensureCompiled()
    const pathname = slicePath(request.url)
    let dispatch = tree.matchStatic(request.method, pathname)
    let params = EMPTY_PARAMS
    if (dispatch === undefined) {
      const hit = tree.match(request.method, pathname)
      if (hit !== undefined) {
        dispatch = hit.handler
        params = hit.params
      }
    }
    if (dispatch === undefined && request.method === 'HEAD') {
      dispatch = tree.matchStatic('GET', pathname)
      if (dispatch === undefined) {
        const hit = tree.match('GET', pathname)
        if (hit !== undefined) {
          dispatch = hit.handler
          params = hit.params
        }
      }
    }
    if (dispatch !== undefined) {
      const result = dispatch(request, params)
      if (request.method !== 'HEAD')
        return result
      return result instanceof Promise
        ? result.then(stripBody)
        : stripBody(result)
    }
    return compiledFallback!(request, EMPTY_PARAMS)
  }

  const withSubLayers = <S2>(
    routes: readonly StoredRoute<S2>[],
    subLayers: readonly Layer[],
  ): readonly StoredRoute<S2>[] =>
    subLayers.length === 0
      ? routes
      : routes.map(r => ({
          ...r,
          layers: [
            ...subLayers,
            ...r.layers,
          ],
        }))

  const routerObject: Router<S> & { readonly [ROUTER_INTERNAL]: RouterInternal } = {
    all: (p, h) => addRoute('ALL', p, h),
    compileRoutes: () => {
      ensureCompiled()
      return compiledList!
    },
    delete: (p, h) => addRoute('DELETE', p, h),
    fallback: h => createRouter(storedRoutes, appState, h, globalLayers, errorHandler),
    fetch,
    get: (p, h) => addRoute('GET', p, h),
    head: (p, h) => addRoute('HEAD', p, h),
    layer: mw => createRouter(storedRoutes, appState, fallbackHandler, [mw, ...globalLayers], errorHandler),
    merge: <S2>(other: Router<S2>) => {
      const internal = getInternal(other)
      return createRouter<S | S2>(
        [
          ...(storedRoutes as readonly StoredRoute<S | S2>[]),
          ...(withSubLayers(other.routes, internal?.g ?? []) as readonly StoredRoute<S | S2>[]),
        ],
        appState,
        (fallbackHandler ?? internal?.f) as RouteHandler<S | S2> | undefined,
        globalLayers,
        errorHandler ?? internal?.e,
      )
    },
    nest: <S2>(prefix: string, sub: Router<S2>) => {
      const internal = getInternal(sub)
      let nextFallback = fallbackHandler as RouteHandler<S | S2> | undefined
      if (nextFallback === undefined && internal?.f !== undefined) {
        const subDispatch = wrapHandler(internal.f as RouteHandler<S | S2>, appState)
        const scope = joinPath(prefix, '/')
        nextFallback = async (request: Request) => {
          if (scope !== '/') {
            const pathname = slicePath(request.url)
            if (pathname !== scope && !pathname.startsWith(`${scope}/`))
              return defaultNotFound()
          }
          return subDispatch(request, EMPTY_PARAMS)
        }
      }
      const prefixed = withSubLayers(sub.routes, internal?.g ?? []).map(r => ({
        ...r,
        path: joinPath(prefix, r.path),
      }))
      return createRouter<S | S2>(
        [
          ...(storedRoutes as readonly StoredRoute<S | S2>[]),
          ...(prefixed as readonly StoredRoute<S | S2>[]),
        ],
        appState,
        nextFallback,
        globalLayers,
        errorHandler ?? internal?.e,
      )
    },
    onError: handlerFn => createRouter(storedRoutes, appState, fallbackHandler, globalLayers, handlerFn),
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
      globalLayers,
      errorHandler,
    ),
    routeLayer: mw => createRouter(
      storedRoutes.map(r => ({
        ...r,
        layers: [mw, ...r.layers],
      })),
      appState,
      fallbackHandler,
      globalLayers,
      errorHandler,
    ),
    [ROUTER_INTERNAL]: {
      e: errorHandler,
      f: fallbackHandler,
      g: globalLayers,
    },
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
        globalLayers,
        errorHandler,
      )
    },
  }

  return routerObject
}

export const router = <S = never>(): Router<S> =>
  createRouter<S>([], undefined as S)
