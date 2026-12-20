import type { Layer } from '../index.js'

import { copyExtensions, getRequestContext, registerRequestContext } from '../extractors.js'

export interface BodyLimitOptions {
  readonly maxSize: number
  readonly onLimit?: (req: Request) => Promise<Response> | Response
}

const defaultLimitResponse = (): Response =>
  new Response('Payload Too Large', { status: 413 })

export const bodyLimit = (options: BodyLimitOptions): Layer => {
  const { maxSize } = options
  const onLimit = options.onLimit ?? defaultLimitResponse

  return async (req, next) => {
    const cl = req.headers.get('content-length')
    if (cl !== null && Number.parseInt(cl, 10) > maxSize)
      return onLimit(req)

    if (req.body === null || req.method === 'GET' || req.method === 'HEAD')
      return next(req)

    const reader = req.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      let done = false
      while (!done) {
        const result = await reader.read()
        done = result.done
        if (result.value !== undefined) {
          total += result.value.byteLength
          if (total > maxSize) {
            await reader.cancel()
            return await onLimit(req)
          }
          chunks.push(result.value)
        }
      }
    }
    finally {
      reader.releaseLock()
    }

    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }

    const bufferedReq = new Request(req.url, {
      body: merged,
      headers: req.headers,
      method: req.method,
    })
    copyExtensions(req, bufferedReq)
    const context = getRequestContext(req)
    if (context !== undefined)
      registerRequestContext(bufferedReq, context.params, context.state)
    return next(bufferedReq)
  }
}
