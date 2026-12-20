import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { MaybePromise } from './response.js'

import { getQueryParam, parseQuery } from './radix.js'
import { json } from './response.js'

export type { StandardSchemaV1 } from '@standard-schema/spec'

export interface ExtensionKey<T> {
  readonly _type?: T
  readonly id: symbol
}

const EXT_SLOT = Symbol.for('hypx.http.extensions')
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

export interface Extractor<out Output, in S = never> {
  readonly extract: (ctx: ExtractionContext<S>) => MaybePromise<Output>
}

export type ExtractOutputs<T extends readonly Extractor<unknown, never>[]> = {
  [K in keyof T]: T[K] extends Extractor<infer O, never> ? O : never
}

export type ExtractState<T extends readonly Extractor<unknown, never>[]>
  = T[number] extends Extractor<unknown, infer S> ? S : never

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
  label: string,
): MaybePromise<T> => {
  const result = schema['~standard'].validate(raw)
  if (result instanceof Promise) {
    return result.then((resolved) => {
      if (resolved.issues !== undefined)
        throw new Rejection(statusCode, `Invalid ${label}`, resolved.issues)
      return resolved.value
    })
  }
  if (result.issues !== undefined)
    throw new Rejection(statusCode, `Invalid ${label}`, result.issues)
  return result.value
}

export const req = (): Extractor<Request> => ({
  extract: ctx => ctx.req,
})

export const headers = (): Extractor<Headers> => ({
  extract: ctx => ctx.req.headers,
})

export const state = <S>(): Extractor<S, S> => ({
  extract: ctx => ctx.state,
})

export interface JsonBodyExtractor {
  (): Extractor<unknown>
  <T>(): Extractor<T>
  <T>(schema: StandardSchemaV1<unknown, T>): Extractor<T>
}

export interface PathExtractor {
  (): Extractor<Record<string, string>>
  (key: string): Extractor<string>
  <T>(): Extractor<T>
  <T>(schema: StandardSchemaV1<unknown, T>): Extractor<T>
}

export interface QueryExtractor {
  (): Extractor<Record<string, string>>
  (key: string): Extractor<string | undefined>
  <T>(): Extractor<T>
  <T>(schema: StandardSchemaV1<unknown, T>): Extractor<T>
}

export const extension = <T>(key: ExtensionKey<T>): Extractor<T | undefined> => ({
  extract: ctx => getExtension(ctx.req, key),
})

const assertBodyUnused = (request: Request): void => {
  if (request.bodyUsed)
    throw new Rejection(400, 'Request body already read')
}

/* eslint-disable ts/promise-function-async -- Sync fast path avoids allocating Promises when extractors resolve synchronously */
export const path: PathExtractor = <T = Record<string, string>>(
  schemaOrKey?: StandardSchemaV1<unknown, T> | string,
): Extractor<T> => {
  if (typeof schemaOrKey === 'string') {
    return {
      extract: (ctx) => {
        const value = ctx.params[schemaOrKey] as string | undefined
        if (value === undefined) {
          throw new Error(
            `Unknown path param "${schemaOrKey}". Available: ${Object.keys(ctx.params).join(', ')}`,
          )
        }
        return value as T
      },
    }
  }
  return {
    extract: ctx =>
      schemaOrKey === undefined
        ? ctx.params as T
        : applySchema(ctx.params, schemaOrKey, 400, 'path parameters'),
  }
}

export const query: QueryExtractor = <T = Record<string, string>>(
  schemaOrKey?: StandardSchemaV1<unknown, T> | string,
): Extractor<T> => {
  if (typeof schemaOrKey === 'string') {
    return {
      extract: ctx => getQueryParam(ctx.req.url, schemaOrKey) as T,
    }
  }
  return {
    extract: (ctx) => {
      const parsed = parseQuery(ctx.req.url)
      return schemaOrKey === undefined
        ? parsed as T
        : applySchema(parsed, schemaOrKey, 400, 'query parameters')
    },
  }
}

export const cookie = (name: string): Extractor<string | undefined> => ({
  extract: (ctx) => {
    const header = ctx.req.headers.get('cookie')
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
  },
})

export const textBody = (): Extractor<string> => ({
  extract: (ctx) => {
    assertBodyUnused(ctx.req)
    return ctx.req.text()
  },
})
/* eslint-enable ts/promise-function-async */

export const jsonBody: JsonBodyExtractor = <T = unknown>(
  schema?: StandardSchemaV1<unknown, T>,
): Extractor<T> => ({
  extract: async (ctx) => {
    assertBodyUnused(ctx.req)
    let parsed: unknown
    try {
      parsed = await ctx.req.json()
    }
    catch {
      throw new Rejection(400, 'Invalid JSON body')
    }
    return schema === undefined
      ? parsed as T
      : applySchema(parsed, schema, 422, 'JSON body')
  },
})

export interface FormBodyExtractor {
  (): Extractor<Record<string, File | string>>
  <T>(): Extractor<T>
  <T>(schema: StandardSchemaV1<unknown, T>): Extractor<T>
}

export const formBody: FormBodyExtractor = <T = Record<string, File | string>>(
  schema?: StandardSchemaV1<unknown, T>,
): Extractor<T> => ({
  extract: async (ctx) => {
    assertBodyUnused(ctx.req)
    const form = await ctx.req.formData()
    const parsed: Record<string, File | string> = {}
    for (const [key, value] of form.entries())
      parsed[key] = value
    return schema === undefined
      ? parsed as T
      : applySchema(parsed, schema, 422, 'form body')
  },
})
