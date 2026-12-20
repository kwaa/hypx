export type IntoResponse
  = | ArrayBuffer
    | ArrayBufferView
    | Blob
    | boolean
    | FormData
    | null
    | number
    | ReadableStream<Uint8Array>
    | readonly unknown[]
    | Record<string, unknown>
    | Response
    | string
    | undefined
    | URLSearchParams

export type MaybePromise<T> = Promise<T> | T

const JSON_CT = 'application/json; charset=utf-8'
const TEXT_CT = 'text/plain; charset=utf-8'
const HTML_CT = 'text/html; charset=utf-8'

const JSON_INIT: ResponseInit = {
  headers: { 'content-type': JSON_CT },
}
const HTML_INIT: ResponseInit = {
  headers: { 'content-type': HTML_CT },
}
const TEXT_INIT: ResponseInit = {
  headers: { 'content-type': TEXT_CT },
}

const withContentType = (
  contentType: string,
  defaultInit: ResponseInit,
  init?: ResponseInit,
): ResponseInit => {
  if (init === undefined)
    return defaultInit
  const raw = init.headers
  if (raw === undefined) {
    return {
      ...init,
      headers: { 'content-type': contentType },
    }
  }
  // eslint-disable-next-line ts/no-unnecessary-type-assertion -- DOM HeadersInit vs undici HeadersInit mismatch
  const headers = new Headers(raw as ConstructorParameters<typeof Headers>[0])
  if (!headers.has('content-type'))
    headers.set('content-type', contentType)
  return { ...init, headers }
}

export const json = (data: unknown, init?: ResponseInit): Response =>
  new Response(JSON.stringify(data), withContentType(JSON_CT, JSON_INIT, init))

export const text = (body: string, init?: ResponseInit): Response =>
  init === undefined
    ? new Response(body)
    : new Response(body, withContentType(TEXT_CT, TEXT_INIT, init))

export const html = (body: string, init?: ResponseInit): Response =>
  new Response(body, withContentType(HTML_CT, HTML_INIT, init))

export const status = (code: number, body?: ConstructorParameters<typeof Response>[0], init?: ResponseInit): Response =>
  new Response(body ?? null, init === undefined
    ? { status: code }
    : { ...init, status: code })

export const redirect = (location: string, code = 302): Response =>
  new Response(null, {
    headers: { location },
    status: code,
  })

export const toResponse = (value: IntoResponse): Response => {
  if (typeof value === 'string')
    return new Response(value)
  if (value instanceof Response)
    return value
  if (value === null || value === undefined)
    return new Response(null)
  if (typeof value === 'object' && !Array.isArray(value)) {
    const proto: unknown = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null)
      return new Response(value as ConstructorParameters<typeof Response>[0])
  }
  return json(value)
}

export const withHeader = (response: Response, name: string, value: string): Response => {
  response.headers.set(name, value)
  return response
}

export interface SetCookieOptions {
  readonly domain?: string
  readonly expires?: Date
  readonly httpOnly?: boolean
  readonly maxAge?: number
  readonly path?: string
  readonly sameSite?: 'Lax' | 'None' | 'Strict'
  readonly secure?: boolean
}

export const setCookie = (response: Response, name: string, value: string, options?: SetCookieOptions): Response => {
  let cookie = `${name}=${encodeURIComponent(value)}; Path=${options?.path ?? '/'}`
  if (options?.maxAge !== undefined)
    cookie += `; Max-Age=${options.maxAge}`
  if (options?.domain !== undefined)
    cookie += `; Domain=${options.domain}`
  if (options?.expires !== undefined)
    cookie += `; Expires=${options.expires.toUTCString()}`
  if (options?.httpOnly === true)
    cookie += '; HttpOnly'
  if (options?.secure === true)
    cookie += '; Secure'
  if (options?.sameSite !== undefined)
    cookie += `; SameSite=${options.sameSite}`
  response.headers.append('set-cookie', cookie)
  return response
}
