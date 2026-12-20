import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { MaybePromise } from './response.js'

import { getQueryParam, parseQuery } from './radix.js'
import { json } from './response.js'

export type { StandardSchemaV1 } from '@standard-schema/spec'

export interface ExtensionKey<T> {
  readonly _type?: T
  readonly id: symbol
}

const EXT_SLOT = Symbol.for('hypx.server.extensions')
const fallbackExtMap = new WeakMap<Request, Map<symbol, unknown>>()
type RequestWithExt = Request & { [EXT_SLOT]?: Map<symbol, unknown> }

const getExtBag = (request: Request): Map<symbol, unknown> | undefined =>
  (request as RequestWithExt)[EXT_SLOT] ?? fallbackExtMap.get(request)

export const createExtension = <T>(name?: string): ExtensionKey<T> => ({
  id: Symbol(name),
})

export const setExtension = <T>(request: Request, key: ExtensionKey<T>, value: T): void => {
  let bag = getExtBag(request)
  if (bag === undefined) {
    bag = new Map()
    try {
      (request as RequestWithExt)[EXT_SLOT] = bag
    }
    catch {
      fallbackExtMap.set(request, bag)
    }
  }
  bag.set(key.id, value)
}

export const getExtension = <T>(request: Request, key: ExtensionKey<T>): T | undefined =>
  getExtBag(request)?.get(key.id) as T | undefined

export const copyExtensions = (from: Request, to: Request): void => {
  const bag = getExtBag(from)
  if (bag === undefined)
    return
  const copy = new Map(bag)
  try {
    (to as RequestWithExt)[EXT_SLOT] = copy
  }
  catch {
    fallbackExtMap.set(to, copy)
  }
}

export interface ExtractionContext<
  S = unknown,
  P extends Record<string, string> = Record<string, string>,
> {
  readonly params: P
  readonly req: Request
  readonly state: S
}

export class Rejection extends Error {
  readonly issues?: readonly StandardSchemaV1.Issue[]
  readonly status: number

  constructor(status: number, message: string, issues?: readonly StandardSchemaV1.Issue[]) {
    super(message)
    this.name = 'Rejection'
    this.status = status
    this.issues = issues
  }

  toResponse(): Response {
    return json(
      this.issues === undefined
        ? { error: this.message }
        : { error: this.message, issues: this.issues },
      { status: this.status },
    )
  }
}

const applySchema = <T>(
  raw: unknown,
  schema: StandardSchemaV1<unknown, T>,
  statusCode: number,
): MaybePromise<T> => {
  const result = schema['~standard'].validate(raw)
  if (result instanceof Promise) {
    return result.then((resolved) => {
      if (resolved.issues !== undefined)
        throw new Rejection(statusCode, 'Validation failed', resolved.issues)
      return resolved.value
    })
  }
  if (result.issues !== undefined)
    throw new Rejection(statusCode, 'Validation failed', result.issues)
  return result.value
}

const assertBodyUnused = (request: Request): void => {
  if (request.bodyUsed)
    throw new Rejection(400, 'Request body already read')
}

interface RequestContext {
  params: Record<string, string>
  state: unknown
}

// Attached to the Request itself (like EXT_SLOT) so the context survives
// across separately bundled entries/chunks; the WeakMap is only a fallback
// for non-extensible request objects.
const CTX_SLOT = Symbol.for('hypx.server.requestContext')
type RequestWithContext = Request & { [CTX_SLOT]?: RequestContext }
const fallbackContexts = new WeakMap<Request, RequestContext>()

export const registerRequestContext = (request: Request, params: Record<string, string>, state: unknown): void => {
  const context: RequestContext = { params, state }
  try {
    ;(request as RequestWithContext)[CTX_SLOT] = context
  }
  catch {
    fallbackContexts.set(request, context)
  }
}

export const getRequestContext = (request: Request): RequestContext | undefined =>
  (request as RequestWithContext)[CTX_SLOT] ?? fallbackContexts.get(request)

export const param = (request: Request, name: string): string | undefined =>
  getRequestContext(request)?.params[name]

export const state = <S>(request: Request): S =>
  getRequestContext(request)?.state as S

export interface QueryReader {
  (req: Request): Record<string, string>
  (req: Request, name: string): string | undefined
}

export function query(req: Request): Record<string, string>
export function query(req: Request, name: string): string | undefined
// eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- overload implementations require a function declaration
export function query(req: Request, name?: string): Record<string, string> | string | undefined {
  return name === undefined
    ? parseQuery(req.url)
    : getQueryParam(req.url, name)
}

export const validate = <T>(schema: StandardSchemaV1<unknown, T>, value: unknown): MaybePromise<T> =>
  applySchema(value, schema, 400)

export const cookie = (request: Request, name: string): string | undefined => {
  const header = request.headers.get('cookie')
  if (header === null)
    return undefined
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1)
      continue
    if (part.slice(0, eq).trim() === name) {
      const raw = part.slice(eq + 1).trim()
      try {
        return decodeURIComponent(raw)
      }
      catch {
        return raw
      }
    }
  }
  return undefined
}

export const textBody = async (request: Request): Promise<string> => {
  assertBodyUnused(request)
  return request.text()
}

export interface JsonBodyReader {
  <T = unknown>(req: Request): Promise<T>
  <T>(req: Request, schema: StandardSchemaV1<unknown, T>): Promise<T>
}

export const jsonBody: JsonBodyReader = async <T>(request: Request, schema?: StandardSchemaV1<unknown, T>): Promise<T> => {
  assertBodyUnused(request)
  let parsed: unknown
  try {
    parsed = await request.json()
  }
  catch {
    throw new Rejection(400, 'Invalid JSON body')
  }
  return schema === undefined
    ? parsed as T
    : applySchema(parsed, schema, 422)
}

export interface FormBodyReader {
  (req: Request): Promise<Record<string, File | string>>
  <T>(req: Request): Promise<T>
  <T>(req: Request, schema: StandardSchemaV1<unknown, T>): Promise<T>
}

export const formBody: FormBodyReader = async <T = Record<string, File | string>>(request: Request, schema?: StandardSchemaV1<unknown, T>): Promise<T> => {
  assertBodyUnused(request)
  const parsed: Record<string, File | string> = {}
  try {
    const form = await request.formData()
    for (const [key, value] of form.entries())
      parsed[key] = value
  }
  catch {
    throw new Rejection(400, 'Invalid form body')
  }
  return schema === undefined
    ? parsed as T
    : applySchema(parsed, schema, 422)
}
