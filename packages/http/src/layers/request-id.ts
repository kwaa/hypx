import type { ExtensionKey } from '../extractors.js'
import type { Layer } from '../index.js'

import { createExtension, setExtension } from '../extractors.js'

export interface RequestIdOptions {
  readonly generator?: (req: Request) => string
  readonly headerName?: string
}

export const requestIdKey: ExtensionKey<string> = createExtension<string>('hypx.requestId')

export const requestId = (options: RequestIdOptions = {}): Layer => {
  const headerName = options.headerName ?? 'x-request-id'
  const generate = options.generator ?? (() => crypto.randomUUID())

  return async (req, next) => {
    const incoming = req.headers.get(headerName)
    const id = incoming !== null && incoming.length > 0
      ? incoming
      : generate(req)
    setExtension(req, requestIdKey, id)
    const res = await next(req)
    const headers = new Headers(res.headers)
    headers.set(headerName, id)
    return new Response(res.body, {
      headers,
      status: res.status,
      statusText: res.statusText,
    })
  }
}
