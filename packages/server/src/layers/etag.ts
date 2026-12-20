import type { Layer } from '../index.js'

export interface EtagOptions {
  readonly weak?: boolean
}

const toHex = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer)
  let out = ''
  for (const byte of bytes)
    out += byte.toString(16).padStart(2, '0')
  return out
}

const matchesEtag = (ifNoneMatch: null | string, tag: string): boolean => {
  if (ifNoneMatch === null)
    return false
  if (ifNoneMatch.trim() === '*')
    return true
  const normalized = tag.startsWith('W/')
    ? tag.slice(2)
    : tag
  for (const raw of ifNoneMatch.split(',')) {
    const candidate = raw.trim()
    const clean = candidate.startsWith('W/')
      ? candidate.slice(2)
      : candidate
    if (clean === normalized)
      return true
  }
  return false
}

export const etag = (options: EtagOptions = {}): Layer => {
  const weak = options.weak === true

  return async (req, next) => {
    const res = await next(req)
    if (
      (req.method !== 'GET' && req.method !== 'HEAD')
      || res.status !== 200
      || res.body === null
      || res.headers.has('etag')
    ) {
      return res
    }

    const body = await res.arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', body)
    const tag = `${weak ? 'W/' : ''}"${toHex(digest).slice(0, 32)}"`

    const headers = new Headers(res.headers)
    headers.set('etag', tag)

    if (matchesEtag(req.headers.get('if-none-match'), tag))
      return new Response(null, { headers, status: 304 })

    return new Response(req.method === 'HEAD'
      ? null
      : body, {
      headers,
      status: res.status,
      statusText: res.statusText,
    })
  }
}
