import { NullProtoObj } from './null-proto.js'

// Compressed-prefix radix router with O(1) static lookup, first-char index dispatch,
// zero segment-slice allocations on static prefixes, and backtracking for overlapping routes.

export interface RadixRouter<T> {
  add: (method: string, path: string, handler: T) => void
  allowedMethods: (path: string) => string[]
  match: (method: string, path: string) => RouteMatch<T> | undefined
  matchStatic: (method: string, path: string) => T | undefined
}

export interface RouteMatch<T> {
  handler: T
  params: Record<string, string>
}

const NODE_STATIC = 0
const NODE_PARAM = 1
const NODE_CATCHALL = 2

interface RadixNode<T> {
  children: RadixNode<T>[]
  indices: string
  kind: number
  paramChild: RadixNode<T> | undefined
  paramName: string
  prefix: string
  value: T | undefined
  wildcardChild: RadixNode<T> | undefined
}

const createNode = <T>(prefix: string, kind: number, paramName = ''): RadixNode<T> => ({
  children: [],
  indices: '',
  kind,
  paramChild: undefined,
  paramName,
  prefix,
  value: undefined,
  wildcardChild: undefined,
})

const commonPrefixLen = (a: string, b: string): number => {
  const max = Math.min(a.length, b.length)
  let i = 0
  while (i < max && a.charCodeAt(i) === b.charCodeAt(i))
    ++i
  return i
}

const decodeParam = (raw: string): string => {
  if (!raw.includes('%'))
    return raw
  try {
    return decodeURIComponent(raw)
  }
  catch {
    return raw
  }
}

const decodeSegment = (raw: string): string => {
  if (!raw.includes('%') && !raw.includes('+'))
    return raw
  try {
    return decodeURIComponent(raw.replaceAll('+', ' '))
  }
  catch {
    return raw
  }
}

/**
 * Extracts pathname from a full URL string without allocating a URL instance.
 */
export const slicePath = (url: string): string => {
  const start = url.charCodeAt(0) === 47
    ? 0
    : url.indexOf('/', 8)
  if (start === -1)
    return '/'
  const queryStart = url.indexOf('?', start)
  return queryStart === -1
    ? url.slice(start)
    : url.slice(start, queryStart)
}

/**
 * Lazily parses query string parameters from a URL string without allocating URLSearchParams.
 */
export const parseQuery = (url: string): Record<string, string> => {
  const result: Record<string, string> = new NullProtoObj<Record<string, string>>()
  const queryStart = url.indexOf('?')
  if (queryStart === -1)
    return result

  const hash = url.indexOf('#', queryStart)
  const len = hash === -1
    ? url.length
    : hash
  let pos = queryStart + 1
  while (pos < len) {
    let amp = url.indexOf('&', pos)
    if (amp === -1 || amp > len)
      amp = len
    if (amp > pos) {
      const eq = url.indexOf('=', pos)
      if (eq === -1 || eq > amp) {
        result[decodeSegment(url.slice(pos, amp))] = ''
      }
      else {
        result[decodeSegment(url.slice(pos, eq))] = decodeSegment(url.slice(eq + 1, amp))
      }
    }
    pos = amp + 1
  }
  return result
}

const matchQueryKey = (url: string, pos: number, keyEnd: number, key: string): boolean => {
  if (keyEnd - pos === key.length && url.startsWith(key, pos))
    return true
  const rawKey = url.slice(pos, keyEnd)
  return (rawKey.includes('%') || rawKey.includes('+')) && decodeSegment(rawKey) === key
}

/**
 * Extracts a single query parameter from a URL string with zero dictionary allocation.
 */
export const getQueryParam = (url: string, key: string): string | undefined => {
  const queryStart = url.indexOf('?')
  if (queryStart === -1)
    return undefined
  const hash = url.indexOf('#', queryStart)
  const limit = hash === -1
    ? url.length
    : hash
  let pos = queryStart + 1
  while (pos < limit) {
    const amp = url.indexOf('&', pos)
    const end = amp === -1 || amp > limit
      ? limit
      : amp
    const eq = url.indexOf('=', pos)
    const hasEq = eq !== -1 && eq < end
    if (matchQueryKey(url, pos, hasEq ? eq : end, key)) {
      return hasEq
        ? decodeSegment(url.slice(eq + 1, end))
        : ''
    }
    pos = end + 1
  }
  return undefined
}

export const isDynamicPath = (path: string): boolean =>
  path.includes(':') || path.includes('*') || path.includes('{')

export const isWildcardPath = (path: string): boolean =>
  path.includes('*')

export const joinPath = (prefix: string, path: string): string => {
  const p = prefix.endsWith('/') && prefix.length > 1
    ? prefix.slice(0, -1)
    : prefix
  if (path === '/' || path === '')
    return p || '/'
  const s = path.startsWith('/')
    ? path
    : `/${path}`
  return p === '/'
    ? s
    : `${p}${s}`
}

interface ParsedToken {
  end: number
  kind: number
  name: string
  start: number
}

const parseBraceToken = (path: string, start: number): ParsedToken | undefined => {
  const close = path.indexOf('}', start + 1)
  if (close === -1)
    return undefined
  const isCatchall = path.charCodeAt(start + 1) === 42
  return {
    end: close + 1,
    kind: isCatchall
      ? NODE_CATCHALL
      : NODE_PARAM,
    name: isCatchall
      ? path.slice(start + 2, close)
      : path.slice(start + 1, close),
    start,
  }
}

const parseColonToken = (path: string, start: number): ParsedToken => {
  const slash = path.indexOf('/', start + 1)
  const end = slash === -1
    ? path.length
    : slash
  return {
    end,
    kind: NODE_PARAM,
    name: path.slice(start + 1, end),
    start,
  }
}

const findNextDynamic = (path: string, from: number): ParsedToken | undefined => {
  const len = path.length
  for (let i = from; i < len; i++) {
    const ch = path.charCodeAt(i)
    if (ch === 58)
      return parseColonToken(path, i)
    if (ch === 42) {
      return {
        end: len,
        kind: NODE_CATCHALL,
        name: i + 1 < len
          ? path.slice(i + 1)
          : '*',
        start: i,
      }
    }
    if (ch === 123) {
      const brace = parseBraceToken(path, i)
      if (brace !== undefined)
        return brace
    }
  }
  return undefined
}

const splitNode = <T>(node: RadixNode<T>, at: number): void => {
  const child = createNode<T>(node.prefix.slice(at), node.kind, node.paramName)
  child.children = node.children
  child.indices = node.indices
  child.paramChild = node.paramChild
  child.wildcardChild = node.wildcardChild
  child.value = node.value

  node.prefix = node.prefix.slice(0, at)
  node.kind = NODE_STATIC
  node.paramName = ''
  node.children = [child]
  node.indices = child.prefix[0]
  node.paramChild = undefined
  node.wildcardChild = undefined
  node.value = undefined
}

const insertStaticSegment = <T>(root: RadixNode<T>, segment: string): RadixNode<T> => {
  let node = root
  let remaining = segment

  while (remaining.length > 0) {
    const idx = node.indices.indexOf(remaining[0])
    if (idx === -1) {
      const child = createNode<T>(remaining, NODE_STATIC)
      node.indices += remaining[0]
      node.children.push(child)
      return child
    }
    const child = node.children[idx]
    const common = commonPrefixLen(remaining, child.prefix)
    if (common < child.prefix.length)
      splitNode(child, common)
    node = child
    remaining = remaining.slice(common)
  }

  return node
}

const insertRoute = <T>(root: RadixNode<T>, path: string, handler: T): void => {
  let node = root
  let pos = 0

  while (pos < path.length) {
    const tok = findNextDynamic(path, pos)
    if (tok === undefined) {
      node = insertStaticSegment(node, path.slice(pos))
      break
    }
    if (tok.start > pos)
      node = insertStaticSegment(node, path.slice(pos, tok.start))

    if (tok.kind === NODE_CATCHALL) {
      node.wildcardChild ??= createNode<T>('', NODE_CATCHALL, tok.name)
      node.wildcardChild.paramName = tok.name
      node.wildcardChild.value = handler
      return
    }

    node.paramChild ??= createNode<T>('', NODE_PARAM, tok.name)
    node.paramChild.paramName = tok.name
    node = node.paramChild
    pos = tok.end
  }

  node.value = handler
}

const matchEnd = <T>(
  node: RadixNode<T>,
  params: Record<string, string | undefined>,
): T | undefined => {
  if (node.value !== undefined)
    return node.value
  if (node.wildcardChild?.value !== undefined) {
    params[node.wildcardChild.paramName] = ''
    return node.wildcardChild.value
  }
  return undefined
}

/* eslint-disable sonarjs/cognitive-complexity -- Hot-path compressed-prefix radix traversal with backtracking */
const matchRecursive = <T>(
  node: RadixNode<T>,
  path: string,
  pos: number,
  params: Record<string, string | undefined>,
): T | undefined => {
  const len = path.length
  if (pos === len)
    return matchEnd(node, params)

  // 1. Static compressed-prefix child (highest priority, zero segment/char slicing)
  const indices = node.indices
  const indicesLen = indices.length
  if (indicesLen > 0) {
    const ch = path.charCodeAt(pos)
    let idx = -1
    if (indicesLen === 1) {
      if (indices.charCodeAt(0) === ch)
        idx = 0
    }
    else {
      for (let i = 0; i < indicesLen; i++) {
        if (indices.charCodeAt(i) === ch) {
          idx = i
          break
        }
      }
    }
    if (idx !== -1) {
      const child = node.children[idx]
      const prefix = child.prefix
      if (path.startsWith(prefix, pos)) {
        const hit = matchRecursive(child, path, pos + prefix.length, params)
        if (hit !== undefined)
          return hit
      }
    }
  }

  // 2. Parameter child (with automatic backtracking if downstream fails)
  const paramChild = node.paramChild
  if (paramChild !== undefined) {
    const slash = path.indexOf('/', pos)
    const end = slash === -1
      ? len
      : slash
    if (end > pos) {
      const name = paramChild.paramName
      const prev = params[name]
      params[name] = decodeParam(path.slice(pos, end))
      const hit = matchRecursive(paramChild, path, end, params)
      if (hit !== undefined)
        return hit
      if (prev === undefined)
        delete params[name]
      else
        params[name] = prev
    }
  }

  // 3. Catch-all wildcard child (lowest priority)
  const wildcard = node.wildcardChild
  if (wildcard?.value !== undefined) {
    params[wildcard.paramName] = decodeParam(path.slice(pos))
    return wildcard.value
  }

  return undefined
}
/* eslint-enable sonarjs/cognitive-complexity */

export const createRadixRouter = <T>(): RadixRouter<T> => {
  const staticTables: Record<string, Record<string, T> | undefined> = new NullProtoObj<Record<string, Record<string, T> | undefined>>()
  const dynamicRoots: Record<string, RadixNode<T> | undefined> = new NullProtoObj<Record<string, RadixNode<T> | undefined>>()

  const add = (method: string, path: string, handler: T): void => {
    if (!isDynamicPath(path)) {
      const table = (staticTables[method] ??= new NullProtoObj<Record<string, T>>())
      table[path] = handler
      return
    }
    const root = (dynamicRoots[method] ??= createNode<T>('', NODE_STATIC))
    insertRoute(root, path, handler)
  }

  const matchStatic = (method: string, path: string): T | undefined =>
    staticTables[method]?.[path] ?? staticTables.ALL?.[path]

  const match = (method: string, path: string): RouteMatch<T> | undefined => {
    const dynRoot = dynamicRoots[method]
    if (dynRoot !== undefined) {
      const params: Record<string, string> = new NullProtoObj<Record<string, string>>()
      const hit = matchRecursive(dynRoot, path, 0, params)
      if (hit !== undefined)
        return { handler: hit, params }
    }
    const allRoot = dynamicRoots.ALL
    if (allRoot !== undefined) {
      const params: Record<string, string> = new NullProtoObj<Record<string, string>>()
      const hit = matchRecursive(allRoot, path, 0, params)
      if (hit !== undefined)
        return { handler: hit, params }
    }
    return undefined
  }

  const allowedMethods = (path: string): string[] => {
    const methods: string[] = []
    for (const method of Object.keys(staticTables)) {
      if (method !== 'ALL' && staticTables[method]?.[path] !== undefined)
        methods.push(method)
    }
    for (const method of Object.keys(dynamicRoots)) {
      if (method === 'ALL' || methods.includes(method))
        continue
      const root = dynamicRoots[method]
      if (root !== undefined && matchRecursive(root, path, 0, new NullProtoObj<Record<string, string>>()) !== undefined)
        methods.push(method)
    }
    return methods
  }

  return {
    add,
    allowedMethods,
    match,
    matchStatic,
  }
}
