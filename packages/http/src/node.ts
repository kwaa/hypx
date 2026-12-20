import type { IncomingMessage, OutgoingHttpHeaders, Server, ServerResponse } from 'node:http'

import type { Router } from './index.js'

import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'

import { NullProtoObj } from './null-proto.js'

export type NodeRequestListener = (req: IncomingMessage, res: ServerResponse) => void

export interface NodeServeOptions {
  readonly hostname?: string
  readonly overrideGlobalResponse?: boolean
  readonly port?: number
}

type FastResponseBody = ConstructorParameters<typeof Response>[0]
type FastResponseCache = [body: FastResponseBody, init: ResponseInit | undefined]

const FAST_CACHE = Symbol('hypx.responseCache')
const FAST_NATIVE = Symbol('hypx.responseNative')
const REQ_NATIVE = Symbol('hypx.requestNative')
const NativeResponse = globalThis.Response

interface FastResponseInternal {
  [FAST_CACHE]?: FastResponseCache
  [FAST_NATIVE]?: Response
}

type FastResponseLike = FastResponseInternal & Response

const delegateProps = <T extends object, U extends object>(
  proto: object,
  resolve: (self: T) => U,
  getters: readonly (keyof U)[],
  methods: readonly (keyof U)[],
): void => {
  for (const key of getters) {
    Object.defineProperty(proto, key, {
      configurable: true,
      get(this: T) {
        return resolve(this)[key]
      },
    })
  }
  for (const key of methods) {
    Object.defineProperty(proto, key, {
      configurable: true,
      value(this: T) {
        return (resolve(this)[key] as () => unknown)()
      },
    })
  }
}

const materializeResponse = (self: FastResponseInternal): Response => {
  if (self[FAST_NATIVE] !== undefined)
    return self[FAST_NATIVE]
  const cache = self[FAST_CACHE]
  const native = cache === undefined
    ? new NativeResponse()
    : new NativeResponse(cache[0], cache[1])
  self[FAST_NATIVE] = native
  self[FAST_CACHE] = undefined
  return native
}

// Lightweight lazy Response wrapper (inspired by @hono/node-server):
// defers undici Response allocation unless standard getters/methods are accessed,
// allowing writeResponse to flush string/Uint8Array bodies synchronously.
const createFastResponseClass = (): typeof Response => {
  class FastResponse {
    [FAST_CACHE]: FastResponseCache | undefined;
    [FAST_NATIVE]: Response | undefined

    constructor(body?: FastResponseBody, init?: ResponseInit) {
      this[FAST_CACHE] = [body ?? null, init]
    }

    static [Symbol.hasInstance](instance: unknown): boolean {
      if (this === FastResponse)
        return instance instanceof NativeResponse || Object.prototype.isPrototypeOf.call(FastResponse.prototype, instance as object)
      return Function.prototype[Symbol.hasInstance].call(this, instance)
    }
  }

  Object.setPrototypeOf(FastResponse.prototype, NativeResponse.prototype)
  delegateProps<FastResponseInternal, Response>(
    FastResponse.prototype,
    materializeResponse,
    [
      'body',
      'bodyUsed',
      'headers',
      'ok',
      'redirected',
      'status',
      'statusText',
      'type',
      'url',
    ],
    [
      'arrayBuffer',
      'blob',
      'bytes',
      'clone',
      'formData',
      'json',
      'text',
    ],
  )

  return Object.setPrototypeOf(FastResponse, NativeResponse) as typeof Response
}

const globalState: { fastResponse?: typeof Response } = {}

const installFastResponse = (): void => {
  globalState.fastResponse ??= createFastResponseClass()
  if (globalThis.Response !== globalState.fastResponse)
    globalThis.Response = globalState.fastResponse
}

const readIncomingBuffer = async (req: IncomingMessage): Promise<Buffer> =>
  new Promise<Buffer>((resolve, reject) => {
    let first: Buffer | undefined
    let chunks: Buffer[] | undefined

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string'
        ? Buffer.from(chunk)
        : chunk
      if (first === undefined) {
        first = buf
      }
      else if (chunks === undefined) {
        chunks = [first, buf]
      }
      else {
        chunks.push(buf)
      }
    })
    req.once('end', () => {
      if (chunks !== undefined)
        resolve(Buffer.concat(chunks))
      else
        resolve(first ?? Buffer.alloc(0))
    })
    req.once('error', reject)
  })

const decoderCache: { utf8?: TextDecoder } = {}

const decodeUtf8 = (buf: Buffer): string => {
  decoderCache.utf8 ??= new TextDecoder()
  return decoderCache.utf8.decode(buf)
}

const buildHeaders = (rawHeaders: readonly string[]): Headers => {
  const headers = new Headers()
  for (let i = 0; i + 1 < rawHeaders.length; i += 2)
    headers.append(rawHeaders[i], rawHeaders[i + 1])
  return headers
}

// Monomorphic 6-slot V8 hidden class for lazy IncomingMessage -> Request wrapping.
class LazyNodeRequest {
  _bodyUsed = false
  _headers: Headers | undefined = undefined
  _native: Request | undefined = undefined
  readonly _raw: IncomingMessage
  readonly method: string
  readonly url: string

  get body(): null | ReadableStream<Uint8Array<ArrayBuffer>> {
    if (this.method === 'GET' || this.method === 'HEAD')
      return null
    return this[REQ_NATIVE]().body
  }

  get bodyUsed(): boolean {
    return this._bodyUsed || (this._native?.bodyUsed ?? false)
  }

  get headers(): Headers {
    this._headers ??= buildHeaders(this._raw.rawHeaders)
    return this._headers
  }

  constructor(req: IncomingMessage) {
    this._raw = req
    this.method = req.method ?? 'GET'
    this.url = `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    if (this._native !== undefined)
      return this._native.arrayBuffer()
    this._bodyUsed = true
    const buf = await readIncomingBuffer(this._raw)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
  }

  async bytes(): ReturnType<Request['bytes']> {
    if (this._native !== undefined)
      return this._native.bytes()
    this._bodyUsed = true
    const buf = await readIncomingBuffer(this._raw)
    return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer)
  }

  async json(): Promise<unknown> {
    if (this._native !== undefined)
      return this._native.json()
    this._bodyUsed = true
    const buf = await readIncomingBuffer(this._raw)
    return JSON.parse(decodeUtf8(buf)) as unknown
  }

  [REQ_NATIVE](): Request {
    if (this._native !== undefined)
      return this._native
    const headers = this._headers ?? (this._raw.headers as RequestInit['headers'])
    this._native = this.method === 'GET' || this.method === 'HEAD'
      ? new Request(this.url, { headers, method: this.method })
      : new Request(this.url, {
          body: Readable.toWeb(this._raw),
          duplex: 'half',
          headers,
          method: this.method,
        })
    return this._native
  }

  async text(): Promise<string> {
    if (this._native !== undefined)
      return this._native.text()
    this._bodyUsed = true
    const buf = await readIncomingBuffer(this._raw)
    return decodeUtf8(buf)
  }
}

const resolveLazyRequest = (self: LazyNodeRequest): Request => self[REQ_NATIVE]()

const waitForDrain = async (res: ServerResponse): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    const handlers = {
      abort: () => {},
      drain: () => {},
    }
    const cleanup = (): void => {
      res.off('drain', handlers.drain)
      res.off('close', handlers.abort)
      res.off('error', handlers.abort)
    }
    handlers.drain = (): void => {
      cleanup()
      resolve(true)
    }
    handlers.abort = (): void => {
      cleanup()
      resolve(false)
    }
    res.once('drain', handlers.drain)
    res.once('close', handlers.abort)
    res.once('error', handlers.abort)
  })

const streamBody = async (body: ReadableStream<Uint8Array>, res: ServerResponse): Promise<void> => {
  const reader = body.getReader()
  res.once('close', () => {
    void reader.cancel().catch(() => {})
  })
  try {
    let done = false
    while (!done) {
      const chunk = await reader.read()
      done = chunk.done
      if (chunk.value !== undefined && !res.write(chunk.value) && !(await waitForDrain(res))) {
        void reader.cancel().catch(() => {})
        return
      }
    }
  }
  finally {
    reader.releaseLock()
    if (!res.writableEnded)
      res.end()
  }
}

const extractHeaders = (headers: Headers, contentLength?: number): OutgoingHttpHeaders => {
  const out: OutgoingHttpHeaders = new NullProtoObj<OutgoingHttpHeaders>()
  let hasSetCookie = false
  headers.forEach((value, key) => {
    if (key === 'set-cookie')
      hasSetCookie = true
    else
      out[key] = value
  })
  if (hasSetCookie && typeof headers.getSetCookie === 'function')
    out['set-cookie'] = headers.getSetCookie()
  if (contentLength !== undefined)
    out['content-length'] = contentLength
  return out
}

const writeRecordHeaders = (
  res: ServerResponse,
  status: number,
  rawHeaders: Record<string, string | undefined>,
  contentLength: number | undefined,
): void => {
  if (contentLength === undefined) {
    res.writeHead(status, rawHeaders)
    return
  }
  const flat: string[] = []
  let hasContentLength = false
  for (const [key, val] of Object.entries(rawHeaders)) {
    if (val === undefined)
      continue
    if (key === 'content-length' || key === 'Content-Length')
      hasContentLength = true
    flat.push(key, val)
  }
  if (!hasContentLength)
    flat.push('content-length', String(contentLength))
  res.writeHead(status, flat)
}

const writeInitHeaders = (
  res: ServerResponse,
  status: number,
  init: ResponseInit | undefined,
  contentLength: number | undefined,
): void => {
  const rawHeaders = init?.headers
  if (rawHeaders === undefined) {
    if (contentLength === undefined) {
      res.writeHead(status)
      return
    }
    res.writeHead(status, [
      'content-type',
      'text/plain;charset=UTF-8',
      'content-length',
      String(contentLength),
    ])
    return
  }
  if (rawHeaders instanceof Headers) {
    res.writeHead(status, extractHeaders(rawHeaders, contentLength))
    return
  }
  if (Array.isArray(rawHeaders)) {
    const flat: string[] = []
    for (const [key, value] of rawHeaders)
      flat.push(key, value)
    if (contentLength !== undefined)
      flat.push('content-length', String(contentLength))
    res.writeHead(status, flat)
    return
  }
  writeRecordHeaders(res, status, rawHeaders, contentLength)
}

const tryWriteCached = (response: Response, res: ServerResponse): boolean => {
  const internal = response as FastResponseLike
  const cache = internal[FAST_CACHE]
  if (cache === undefined || internal[FAST_NATIVE] !== undefined)
    return false

  const [body, init] = cache
  const status = init?.status ?? 200

  if (body === null || body === undefined) {
    writeInitHeaders(res, status, init, undefined)
    res.end()
    return true
  }
  if (typeof body === 'string') {
    writeInitHeaders(res, status, init, Buffer.byteLength(body))
    res.end(body)
    return true
  }
  if (body instanceof Uint8Array) {
    writeInitHeaders(res, status, init, body.byteLength)
    res.end(body)
    return true
  }
  return false
}

const writeResponse = async (response: Response, res: ServerResponse): Promise<void> => {
  if (tryWriteCached(response, res))
    return

  const outHeaders = extractHeaders(response.headers)
  const ct = outHeaders['content-type']
  if (typeof ct === 'string' && ct.startsWith('text/event-stream') && response.body !== null) {
    res.writeHead(response.status, outHeaders)
    await streamBody(response.body, res)
    return
  }

  if (response.status === 204 || response.status === 304) {
    res.writeHead(response.status, outHeaders)
    res.end()
    return
  }

  const bytes = await response.bytes()
  outHeaders['content-length'] = bytes.byteLength
  res.writeHead(response.status, outHeaders)
  res.end(bytes)
}

const handleResponse = (response: Response, res: ServerResponse): void => {
  if (tryWriteCached(response, res))
    return
  void writeResponse(response, res).catch(() => {
    if (res.writableEnded)
      return
    res.end()
  })
}

const LazyRequestCtor = Object.setPrototypeOf(
  LazyNodeRequest,
  Request,
) as new (req: IncomingMessage) => Request

const protoState = { initialized: false }

export const toNodeHandler = (
  app: Router<never>,
  options?: Pick<NodeServeOptions, 'overrideGlobalResponse'>,
): NodeRequestListener => {
  if (!protoState.initialized) {
    Object.setPrototypeOf(LazyNodeRequest.prototype, Request.prototype)
    delegateProps<LazyNodeRequest, Request>(
      LazyNodeRequest.prototype,
      resolveLazyRequest,
      [
        'cache',
        'credentials',
        'destination',
        'duplex',
        'integrity',
        'keepalive',
        'mode',
        'redirect',
        'referrer',
        'referrerPolicy',
        'signal',
      ],
      [
        'blob',
        'clone',
        'formData',
        'textStream',
      ],
    )
    protoState.initialized = true
  }
  if (options?.overrideGlobalResponse !== false)
    installFastResponse()
  app.compileRoutes()
  return (req, res) => {
    const request = new LazyRequestCtor(req)
    let result: Promise<Response> | Response
    try {
      result = app.fetch(request)
    }
    catch {
      if (!res.headersSent)
        res.statusCode = 500
      if (!res.writableEnded)
        res.end('Internal Server Error')
      return
    }
    if (result instanceof Promise) {
      void result.then(
        response => handleResponse(response, res),
        () => {
          if (!res.headersSent)
            res.statusCode = 500
          if (!res.writableEnded)
            res.end('Internal Server Error')
        },
      )
      return
    }
    handleResponse(result, res)
  }
}

export const serve = (app: Router<never>, options?: NodeServeOptions): Server => {
  const server = createServer(toNodeHandler(app, options))
  server.listen(options?.port ?? 3000, options?.hostname)
  return server
}
