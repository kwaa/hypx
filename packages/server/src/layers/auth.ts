import type { ExtensionKey } from '../extractors.js'
import type { Layer } from '../index.js'

import { createExtension, setExtension } from '../extractors.js'
import { json } from '../response.js'

export interface BasicAuthOptions {
  readonly password?: string
  readonly realm?: string
  readonly username?: string
  readonly verify?: (username: string, password: string, req: Request) => boolean | Promise<boolean>
}

export interface BearerAuthOptions<T = unknown> {
  readonly extensionKey?: ExtensionKey<T>
  readonly realm?: string
  readonly token?: readonly string[] | string
  readonly verify?: (token: string, req: Request) => MaybeVerified<T> | Promise<MaybeVerified<T>>
}

export type MaybeVerified<T> = boolean | null | T | undefined

export const authTokenKey: ExtensionKey<string> = createExtension<string>('hypx.auth.token')
export const authUserKey: ExtensionKey<string> = createExtension<string>('hypx.auth.user')

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// Constant-time UTF-8 string comparison without Node-only crypto APIs.
const timingSafeEqual = (a: string, b: string): boolean => {
  const bytesA = encoder.encode(a)
  const bytesB = encoder.encode(b)
  const maxLen = Math.max(bytesA.length, bytesB.length)
  let diff = bytesA.length ^ bytesB.length
  for (let i = 0; i < maxLen; i++)
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0)
  return diff === 0
}

const unauthorized = (scheme: string, realm?: string): Response =>
  json({ error: 'Unauthorized' }, {
    headers: {
      'www-authenticate': realm === undefined
        ? scheme
        : `${scheme} realm="${realm}"`,
    },
    status: 401,
  })

const verifyBearer = async <T>(
  token: string,
  options: BearerAuthOptions<T>,
  req: Request,
): Promise<MaybeVerified<T>> => {
  if (options.verify !== undefined)
    return options.verify(token, req)
  if (typeof options.token === 'string')
    return timingSafeEqual(token, options.token)
  if (Array.isArray(options.token)) {
    const candidates: readonly string[] = options.token
    let matched = false
    for (const candidate of candidates) {
      if (timingSafeEqual(token, candidate))
        matched = true
    }
    return matched
  }
  return false
}

export const bearerAuth = <T = string>(options: BearerAuthOptions<T>): Layer =>
  async (req, next) => {
    const header = req.headers.get('authorization')
    if (header === null || !header.startsWith('Bearer '))
      return unauthorized('Bearer', options.realm)
    const token = header.slice(7).trim()
    if (token.length === 0)
      return unauthorized('Bearer', options.realm)
    const verified = await verifyBearer(token, options, req)
    if (verified === false || verified === null || verified === undefined)
      return unauthorized('Bearer', options.realm)
    setExtension(req, authTokenKey, token)
    if (verified !== true)
      setExtension(req, (options.extensionKey ?? authUserKey) as ExtensionKey<T>, verified)
    return next(req)
  }

export const basicAuth = (options: BasicAuthOptions): Layer =>
  async (req, next) => {
    const header = req.headers.get('authorization')
    if (header === null || !header.startsWith('Basic '))
      return unauthorized('Basic', options.realm)
    let decoded: string
    try {
      decoded = decoder.decode(Uint8Array.fromBase64(header.slice(6).trim()))
    }
    catch {
      return unauthorized('Basic', options.realm)
    }
    const colon = decoded.indexOf(':')
    if (colon === -1)
      return unauthorized('Basic', options.realm)
    const user = decoded.slice(0, colon)
    const pass = decoded.slice(colon + 1)
    const ok = options.verify !== undefined
      ? await options.verify(user, pass, req)
      : (
          options.username !== undefined
          && options.password !== undefined
          && timingSafeEqual(user, options.username)
          && timingSafeEqual(pass, options.password)
        )
    if (!ok)
      return unauthorized('Basic', options.realm)
    setExtension(req, authUserKey, user)
    return next(req)
  }
