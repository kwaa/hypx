import type { Layer } from '../index.js'

export type CompressionEncoding = 'deflate' | 'gzip'

export interface CompressOptions {
  readonly encoding?: CompressionEncoding
  readonly threshold?: number
}

const pickEncoding = (acceptEncoding: null | string, preferred?: CompressionEncoding): CompressionEncoding | undefined => {
  if (acceptEncoding === null)
    return undefined
  if (preferred !== undefined) {
    return acceptEncoding.includes(preferred)
      ? preferred
      : undefined
  }
  if (acceptEncoding.includes('gzip'))
    return 'gzip'
  if (acceptEncoding.includes('deflate'))
    return 'deflate'
  return undefined
}

const shouldSkip = (req: Request, res: Response, threshold: number): boolean => {
  if (req.method === 'HEAD' || res.body === null || res.status === 204 || res.status === 304)
    return true
  if (res.headers.has('content-encoding'))
    return true
  const ct = res.headers.get('content-type')
  if (ct !== null && ct.startsWith('text/event-stream'))
    return true
  const cl = res.headers.get('content-length')
  if (cl !== null && Number.parseInt(cl, 10) < threshold)
    return true
  return false
}

export const compress = (options: CompressOptions = {}): Layer => {
  const threshold = options.threshold ?? 1024

  return async (req, next) => {
    const encoding = pickEncoding(req.headers.get('accept-encoding'), options.encoding)
    const res = await next(req)
    if (encoding === undefined || shouldSkip(req, res, threshold))
      return res

    const headers = new Headers(res.headers)
    headers.delete('content-length')
    headers.set('content-encoding', encoding)
    const vary = headers.get('vary')
    if (vary === null)
      headers.set('vary', 'Accept-Encoding')
    else if (!vary.toLowerCase().includes('accept-encoding'))
      headers.set('vary', `${vary}, Accept-Encoding`)

    const compressed = res.body!.pipeThrough(new CompressionStream(encoding))
    return new Response(compressed, {
      headers,
      status: res.status,
      statusText: res.statusText,
    })
  }
}
