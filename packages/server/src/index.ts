import type { ExtractionContext } from './extractors.js'
import type { RadixRouter } from './radix.js'
import type { IntoResponse, MaybePromise } from './response.js'

import { registerRequestContext, Rejection } from './extractors.js'
import { NullProtoObj } from './null-proto.js'
import { createRadixRouter, isDynamicPath, isWildcardPath, joinPath, slicePath } from './radix.js'
import { text, toResponse } from './response.js'

export type {
  ExtensionKey,
  ExtractionContext,
  StandardSchemaV1,
} from './extractors.js'
export {
  cookie,
  createExtension,
  formBody,
  getExtension,
  jsonBody,
  param,
  query,
  Rejection,
  setExtension,
  state,
  textBody,
  validate,
} from './extractors.js'
export type { IntoResponse, MaybePromise, SetCookieOptions } from './response.js'
export { html, json, redirect, setCookie, status, text, withHeader } from './response.js'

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
> = RawHandler<S, P> | Response

export interface Router<S = never> {
  readonly all: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly compileRoutes: () => readonly CompiledRouteEntry[]
  readonly delete: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly fallback: (h: RouteHandler<S>) => Router<S>
  readonly fetch: (req: Request) => MaybePromise<Response>
  readonly get: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly head: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly layer: (mw: Layer) => Router<S>
  readonly merge: <S2>(other: Router<S2>) => Router<S | S2>
  readonly methodNotAllowed: (h: RouteHandler<S>) => Router<S>
  readonly nest: <S2>(prefix: string, sub: Router<S2>) => Router<S | S2>
  readonly notFound: (h: RouteHandler<S>) => Router<S>
  readonly onError: (handler: ErrorHandler) => Router<S>
  readonly options: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly patch: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly post: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly put: <const P extends string, S2 = S>(path: P, ...args: [...layers: Layer[], handler: RouteHandler<S2, ExtractPathParams<P>>]) => Router<S | S2>
  readonly request: (input: Request | string | URL, init?: RequestInit) => MaybePromise<Response>
  readonly routeLayer: (mw: Layer) => Router<S>
  readonly routes: readonly StoredRoute<S>[]
  readonly withState: (appState: S) => Router<S>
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

const ROUTER_INTERNAL = Symbol('hypx.server.routerInternal')

// Short keys keep the size-budgeted entry small: e=errorHandler, f=fallbackHandler, g=globalLayers
interface RouterInternal {
  readonly e?: ErrorHandler
  readonly f?: RouteHandler<never>
  readonly g: readonly Layer[]
  readonly m?: RouteHandler<never>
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

const wrapHandler = <S>(h: RouteHandler<S>, appState: S): DispatchFn => {
  if (h instanceof Response)
    return () => h.clone()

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

const withRequestContext = (dispatch: DispatchFn, appState: unknown): DispatchFn => (request, params): MaybePromise<Response> => {
  if (params !== EMPTY_PARAMS || appState !== undefined)
    registerRequestContext(request, params, appState)
  return dispatch(request, params)
}

const defaultNotFound = (): Response => text('Not Found', { status: 404 })

const stripBody = (res: Response): Response =>
  new Response(null, res)

const withAllow = (res: Response, allowed: string[]): Response => {
  if (!res.headers.has('allow'))
    res.headers.set('allow', allowed.join(', '))
  return res
}

const createRouter = <S>(
  storedRoutes: readonly StoredRoute<S>[],
  appState: S,
  fallbackHandler?: RouteHandler<S>,
  globalLayers: readonly Layer[] = [],
  errorHandler?: ErrorHandler,
  methodNotAllowedHandler?: RouteHandler<S>,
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
      const baseDispatch = wrapErrorHandler(
        applyLayers(wrapHandler(r.handler, appState), combinedLayers, !isDynamicPath(r.path)),
        errorHandler,
      )
      const dispatch = r.handler instanceof Response
        ? baseDispatch
        : withRequestContext(baseDispatch, appState)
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
    const fallbackDispatchInner = fallbackHandler === undefined
      ? undefined
      : wrapHandler(fallbackHandler, appState)
    const methodNotAllowedDispatch = methodNotAllowedHandler === undefined
      ? undefined
      : wrapHandler(methodNotAllowedHandler, appState)
    const baseFallback: DispatchFn = (request): MaybePromise<Response> => {
      const allowed = tree.allowedMethods(slicePath(request.url))
      if (allowed.length > 0) {
        if (allowed.includes('GET') && !allowed.includes('HEAD'))
          allowed.push('HEAD')
        if (methodNotAllowedDispatch !== undefined) {
          const result = methodNotAllowedDispatch(request, EMPTY_PARAMS)
          return result instanceof Promise
            ? result.then(res => withAllow(res, allowed))
            : withAllow(result, allowed)
        }
        return text('Method Not Allowed', {
          headers: {
            allow: allowed.join(', '),
          },
          status: 405,
        })
      }
      return fallbackDispatchInner !== undefined
        ? fallbackDispatchInner(request, EMPTY_PARAMS)
        : defaultNotFound()
    }
    const fallbackDispatch = wrapErrorHandler(
      applyLayers(baseFallback, globalLayers, true),
      errorHandler,
    )
    compiledFallback = (fallbackHandler === undefined || fallbackHandler instanceof Response) && methodNotAllowedHandler === undefined
      ? fallbackDispatch
      : withRequestContext(fallbackDispatch, appState)
    compiledList = list
    compiledTree = tree
    return tree
  }

  const addRoute = <P extends string, S2 = S>(
    method: HttpMethod,
    routePath: P,
    h: RouteHandler<S2, ExtractPathParams<P>>,
    routeLayers: readonly Layer[] = [],
  ): Router<S | S2> =>
    createRouter<S | S2>(
      [
        ...(storedRoutes as readonly StoredRoute<S | S2>[]),
        {
          handler: h as RouteHandler<S | S2>,
          layers: routeLayers,
          method,
          path: routePath,
        },
      ],
      appState,
      fallbackHandler as RouteHandler<S | S2> | undefined,
      globalLayers,
      errorHandler,
      methodNotAllowedHandler as RouteHandler<S | S2> | undefined,
    )

  const addVerb = (method: HttpMethod) => (path: string, ...args: [...Layer[], RouteHandler<S, Record<string, string>>]): Router<S> =>
    addRoute(method, path, args[args.length - 1] as RouteHandler<S, Record<string, string>>, args.slice(0, -1) as Layer[])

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

  return ({
    all: addVerb('ALL'),
    compileRoutes: () => {
      ensureCompiled()
      return compiledList!
    },
    delete: addVerb('DELETE'),
    fallback: h => createRouter(storedRoutes, appState, h, globalLayers, errorHandler, methodNotAllowedHandler),
    fetch,
    get: addVerb('GET'),
    head: addVerb('HEAD'),
    layer: mw => createRouter(storedRoutes, appState, fallbackHandler, [mw, ...globalLayers], errorHandler, methodNotAllowedHandler),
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
        (methodNotAllowedHandler ?? internal?.m) as RouteHandler<S | S2> | undefined,
      )
    },
    methodNotAllowed: h => createRouter(storedRoutes, appState, fallbackHandler, globalLayers, errorHandler, h),
    nest: <S2>(prefix: string, sub: Router<S2>) => {
      const internal = getInternal(sub)
      const nestScope = joinPath(prefix, '/')
      let nextMethodNotAllowed = methodNotAllowedHandler as RouteHandler<S | S2> | undefined
      if (nextMethodNotAllowed === undefined && internal?.m !== undefined) {
        const subMethodDispatch = wrapHandler(internal.m as RouteHandler<S | S2>, appState)
        nextMethodNotAllowed = (request: Request): MaybePromise<Response> => {
          if (nestScope !== '/') {
            const pathname = slicePath(request.url)
            if (pathname !== nestScope && !pathname.startsWith(`${nestScope}/`))
              return text('Method Not Allowed', { status: 405 })
          }
          return subMethodDispatch(request, EMPTY_PARAMS)
        }
      }
      let nextFallback = fallbackHandler as RouteHandler<S | S2> | undefined
      if (nextFallback === undefined && internal?.f !== undefined) {
        const subDispatch = wrapHandler(internal.f as RouteHandler<S | S2>, appState)
        const scope = joinPath(prefix, '/')
        nextFallback = (request: Request): MaybePromise<Response> => {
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
        nextMethodNotAllowed,
      )
    },
    notFound: h => createRouter(storedRoutes, appState, h, globalLayers, errorHandler, methodNotAllowedHandler),
    onError: handlerFn => createRouter(storedRoutes, appState, fallbackHandler, globalLayers, handlerFn, methodNotAllowedHandler),
    options: addVerb('OPTIONS'),
    patch: addVerb('PATCH'),
    post: addVerb('POST'),
    put: addVerb('PUT'),
    request: async (input, init) =>
      fetch(input instanceof Request
        ? input
        : new Request(new URL(input, 'http://localhost').href, init)),
    routeLayer: mw => createRouter(
      storedRoutes.map(r => ({
        ...r,
        layers: [mw, ...r.layers],
      })),
      appState,
      fallbackHandler,
      globalLayers,
      errorHandler,
      methodNotAllowedHandler,
    ),
    [ROUTER_INTERNAL]: {
      e: errorHandler,
      f: fallbackHandler,
      g: globalLayers,
      m: methodNotAllowedHandler,
    },
    routes: storedRoutes,
    withState: nextState => createRouter<S>(storedRoutes, nextState, fallbackHandler, globalLayers, errorHandler, methodNotAllowedHandler),
  }) as Router<S> & { readonly [ROUTER_INTERNAL]: RouterInternal }
}

export const router = <S = never>(): Router<S> =>
  createRouter<S>([], undefined as S)
