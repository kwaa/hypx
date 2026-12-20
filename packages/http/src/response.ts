export type IntoResponse = Response | string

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
  if (!(raw instanceof Headers) && !Array.isArray(raw)) {
    if ('content-type' in raw || 'Content-Type' in raw)
      return init
    return {
      ...init,
      headers: { 'content-type': contentType, ...raw },
    }
  }
  const headers = new Headers(raw)
  if (!headers.has('content-type'))
    headers.set('content-type', contentType)
  return { ...init, headers }
}

export const json = (data: unknown, init?: ResponseInit): Response =>
  new Response(JSON.stringify(data), withContentType(JSON_CT, JSON_INIT, init))

export const text = (body: string, init?: ResponseInit): Response =>
  init === undefined
    ? new Response(body)
    : new Response(body, withContentType(TEXT_CT, JSON_INIT, init))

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

export const toResponse = (value: IntoResponse): Response =>
  typeof value === 'string'
    ? new Response(value)
    : value
