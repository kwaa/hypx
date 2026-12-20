import type { Layer } from '../index.js'

export interface SecureHeadersOptions {
  readonly contentSecurityPolicy?: false | string
  readonly crossOriginOpenerPolicy?: false | string
  readonly referrerPolicy?: false | string
  readonly strictTransportSecurity?: false | string
  readonly xContentTypeOptions?: false | string
  readonly xFrameOptions?: false | string
}

const DEFAULTS: readonly [keyof SecureHeadersOptions, string, string][] = [
  ['xContentTypeOptions', 'x-content-type-options', 'nosniff'],
  ['xFrameOptions', 'x-frame-options', 'SAMEORIGIN'],
  ['referrerPolicy', 'referrer-policy', 'no-referrer'],
  ['crossOriginOpenerPolicy', 'cross-origin-opener-policy', 'same-origin'],
  ['strictTransportSecurity', 'strict-transport-security', 'max-age=15552000; includeSubDomains'],
]

export const secureHeaders = (options: SecureHeadersOptions = {}): Layer => {
  const pairs: [string, string][] = []
  for (const [optKey, headerName, defaultVal] of DEFAULTS) {
    const val = options[optKey]
    if (val === false)
      continue
    pairs.push([headerName, val ?? defaultVal])
  }
  if (typeof options.contentSecurityPolicy === 'string')
    pairs.push(['content-security-policy', options.contentSecurityPolicy])

  return async (req, next) => {
    const res = await next(req)
    const headers = new Headers(res.headers)
    for (const [key, value] of pairs) {
      if (!headers.has(key))
        headers.set(key, value)
    }
    return new Response(res.body, {
      headers,
      status: res.status,
      statusText: res.statusText,
    })
  }
}
