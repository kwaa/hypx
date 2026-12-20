import type { Link, ReactiveFlags, ReactiveNode } from 'alien-signals/system'

import { createReactiveSystem } from 'alien-signals/system'

type Flags = ReactiveFlags

const FLAG_NONE: Flags = 0
const FLAG_DIRTY: Flags = 16
const FLAG_MUTABLE: Flags = 1
const FLAG_PENDING: Flags = 32
const FLAG_RECURSED_CHECK: Flags = 4
const FLAG_WATCHING: Flags = 2

export type AnySignal = Computed<any> | State<any>

const watchedSymbol = Symbol('watched')
const unwatchedSymbol = Symbol('unwatched')

const FLAG_ERROR = 64
// State nodes reuse bit 64 to record that set() already applied equals
const FLAG_STATE_CHANGED = 64

export interface SignalOptions<T> {
  equals?: (a: T, b: T) => boolean
  unwatched?: () => void
  readonly [unwatchedSymbol]?: () => void
  watched?: () => void
  readonly [watchedSymbol]?: () => void
}

interface ComputedNode<T = unknown> extends PolyfillNode<T> {
  computation: () => T
  kind: 'computed'
  owner: Computed<T>
  value: T | undefined
}

type InternalNode = ComputedNode | StateNode | WatcherNode

interface PolyfillNode<T = unknown> extends ReactiveNode {
  equals: (a: T, b: T) => boolean
  owner: Computed<T> | State<T> | Watcher
  unwatched?: () => void
  watchCount: number
  watched?: () => void
}

interface StateNode<T = unknown> extends PolyfillNode<T> {
  currentValue: T
  kind: 'state'
  owner: State<T>
  pendingValue: T
}

interface WatcherNode extends ReactiveNode {
  kind: 'watcher'
  notify: (this: Watcher) => void
  owner: Watcher
}

const state = {
  activeComputed: undefined as ComputedNode | undefined,
  cycle: 0,
  inNotify: false,
  purgeDeps: undefined as ((sub: ReactiveNode) => void) | undefined,
  runDepth: 0,
  unlink: undefined as ((link: Link, sub?: ReactiveNode) => Link | undefined) | undefined,
}

const staleDeps = (node: ReactiveNode): Link | undefined =>
  node.depsTail === undefined
    ? node.deps
    : node.depsTail.nextDep

const updateStateNode = <T>(node: StateNode<T>): boolean => {
  const changed = (node.flags & FLAG_STATE_CHANGED) !== 0
  node.flags = FLAG_MUTABLE
  const prev = node.currentValue
  const next = node.pendingValue
  node.currentValue = next
  return changed || !node.equals.call(node.owner, prev, next)
}

const changeWatched = (node: ComputedNode<any> | StateNode<any>, delta: -1 | 1): void => {
  const count = (node.watchCount += delta)
  if ((delta > 0 && count === 1) || (delta < 0 && count === 0)) {
    if (delta > 0)
      node.watched?.call(node.owner)
    else
      node.unwatched?.call(node.owner)
    if (node.kind === 'computed') {
      let cursor = node.deps
      while (cursor !== undefined) {
        changeWatched(cursor.dep as ComputedNode | StateNode, delta)
        cursor = cursor.nextDep
      }
    }
  }
}

const updateComputedNode = <T>(node: ComputedNode<T>): boolean => {
  ++state.cycle
  node.depsTail = undefined
  const hadError = (node.flags & FLAG_ERROR) !== 0
  const oldValue = node.value
  node.flags = FLAG_MUTABLE | FLAG_RECURSED_CHECK
  const prev = state.activeComputed
  state.activeComputed = node as ComputedNode
  ++state.runDepth
  let changed = false
  try {
    const newValue = node.computation.call(node.owner)
    changed = hadError || !node.equals.call(node.owner, oldValue as T, newValue)
    if (changed)
      node.value = newValue
  }
  catch (err) {
    node.flags |= FLAG_ERROR
    node.value = err as T
    changed = !hadError || oldValue !== err
  }
  finally {
    --state.runDepth
    state.activeComputed = prev
    node.flags &= ~FLAG_RECURSED_CHECK
    if (node.watchCount > 0) {
      let cursor = staleDeps(node)
      while (cursor !== undefined) {
        const next = cursor.nextDep
        changeWatched(cursor.dep as ComputedNode | StateNode, -1)
        state.unlink!(cursor, node)
        cursor = next
      }
    }
    else {
      state.purgeDeps!(node)
    }
  }
  return changed
}

const initComputedNode = <T>(node: ComputedNode<T>): void => {
  node.flags = FLAG_MUTABLE | FLAG_RECURSED_CHECK
  const prev = state.activeComputed
  state.activeComputed = node as ComputedNode
  ++state.runDepth
  try {
    node.value = node.computation.call(node.owner)
  }
  catch (err) {
    node.flags |= FLAG_ERROR
    node.value = err as T
  }
  finally {
    --state.runDepth
    state.activeComputed = prev
    node.flags &= ~FLAG_RECURSED_CHECK
  }
}

const initSystem = () => {
  const created = createReactiveSystem({
    notify: (raw: ReactiveNode) => {
      const node = raw as WatcherNode
      if (!(node.flags & FLAG_WATCHING))
        return
      node.flags &= ~FLAG_WATCHING
      const prevInNotify = state.inNotify
      state.inNotify = true
      try {
        node.notify.call(node.owner)
      }
      finally {
        state.inNotify = prevInNotify
      }
    },
    unwatched: (raw: ReactiveNode) => {
      const node = raw as InternalNode
      if (node.kind === 'computed' && node.depsTail !== undefined) {
        node.depsTail = undefined
        node.flags = FLAG_MUTABLE | FLAG_DIRTY
        state.purgeDeps!(node)
      }
    },
    update: (raw: ReactiveNode): boolean => {
      const node = raw as InternalNode
      if (node.kind === 'computed')
        return updateComputedNode(node)
      if (node.kind === 'state')
        return updateStateNode(node)
      return false
    },
  })
  state.purgeDeps = (sub) => {
    let dep = sub.depsTail === undefined
      ? sub.deps
      : sub.depsTail.nextDep
    while (dep !== undefined)
      dep = created.unlink(dep, sub)
  }
  state.unlink = created.unlink
  return created
}

const {
  checkDirty,
  link,
  propagate,
  shallowPropagate,
} = initSystem()

const linkActive = (node: ComputedNode<any> | StateNode<any>): void => {
  const sub = state.activeComputed
  if (sub !== undefined) {
    const prevTail = node.subsTail
    link(node, sub, state.cycle)
    if (node.subsTail !== prevTail && sub.watchCount > 0)
      changeWatched(node, 1)
  }
}

const assertNotInNotify = (): void => {
  if (state.inNotify)
    throw new Error('Cannot read or write signals inside a Watcher notify callback')
}

const nodeMap = new WeakMap<object, ComputedNode<any> | StateNode<any> | WatcherNode>()

export class Computed<T> {
  readonly #node: ComputedNode<T>

  constructor(computation: () => T, options?: SignalOptions<NoInfer<T>>) {
    this.#node = {
      computation,
      deps: undefined,
      depsTail: undefined,
      equals: options?.equals ?? Object.is,
      flags: FLAG_NONE,
      kind: 'computed',
      owner: this,
      subs: undefined,
      subsTail: undefined,
      unwatched: options?.[unwatchedSymbol] ?? options?.unwatched,
      value: undefined,
      watchCount: 0,
      watched: options?.[watchedSymbol] ?? options?.watched,
    }
    nodeMap.set(this, this.#node)
  }

  get(): T {
    assertNotInNotify()
    const node = this.#node
    if (node.flags & FLAG_RECURSED_CHECK)
      throw new Error('Cycle detected')
    const flags = node.flags
    if (
      flags & FLAG_DIRTY
      || (
        flags & FLAG_PENDING
        && node.deps !== undefined
        && (checkDirty(node.deps, node) || ((node.flags = flags & ~FLAG_PENDING), false))
      )
    ) {
      if (updateComputedNode(node)) {
        const subs = node.subs
        if (subs !== undefined)
          shallowPropagate(subs)
      }
    }
    else if (!(flags & FLAG_MUTABLE)) {
      initComputedNode(node)
    }

    linkActive(node)

    if (node.flags & FLAG_ERROR)
      throw node.value

    return node.value as T
  }
}

export class State<T> {
  readonly #node: StateNode<T>

  constructor(initialValue: T, options?: SignalOptions<NoInfer<T>>) {
    this.#node = {
      currentValue: initialValue,
      deps: undefined,
      depsTail: undefined,
      equals: options?.equals ?? Object.is,
      flags: FLAG_MUTABLE,
      kind: 'state',
      owner: this,
      pendingValue: initialValue,
      subs: undefined,
      subsTail: undefined,
      unwatched: options?.[unwatchedSymbol] ?? options?.unwatched,
      watchCount: 0,
      watched: options?.[watchedSymbol] ?? options?.watched,
    }
    nodeMap.set(this, this.#node)
  }

  get(): T {
    assertNotInNotify()
    const node = this.#node
    if (node.flags & FLAG_DIRTY && updateStateNode(node)) {
      const subs = node.subs
      if (subs !== undefined)
        shallowPropagate(subs)
    }
    linkActive(node)
    return node.currentValue
  }

  set(value: T): void {
    assertNotInNotify()
    const node = this.#node
    if (node.equals.call(node.owner, node.pendingValue, value))
      return
    node.pendingValue = value
    node.flags = FLAG_MUTABLE | FLAG_DIRTY | ((node.flags & FLAG_DIRTY) === 0
      ? FLAG_STATE_CHANGED
      : 0)
    const subs = node.subs
    if (subs !== undefined)
      propagate(subs, state.runDepth > 0)
  }
}

const nodeOf = (signal: unknown, sink: boolean): InternalNode => {
  if (signal instanceof Computed || (sink && signal instanceof Watcher) || (!sink && signal instanceof State))
    return nodeMap.get(signal) as InternalNode
  throw new TypeError('Expected a signal')
}

export class Watcher {
  readonly #node: WatcherNode

  constructor(notify: (this: Watcher) => void) {
    this.#node = {
      deps: undefined,
      depsTail: undefined,
      flags: FLAG_WATCHING,
      kind: 'watcher',
      notify,
      owner: this,
      subs: undefined,
      subsTail: undefined,
    }
    nodeMap.set(this, this.#node)
  }

  getPending(): Computed<unknown>[] {
    const pending: Computed<unknown>[] = []
    let cursor = this.#node.deps
    while (cursor !== undefined) {
      const dep = cursor.dep as InternalNode
      if (dep.kind === 'computed' && (dep.flags & (FLAG_DIRTY | FLAG_PENDING)))
        pending.push(dep.owner)
      cursor = cursor.nextDep
    }
    return pending
  }

  unwatch(...signals: AnySignal[]): void {
    const node = this.#node
    for (const sig of signals) {
      const target = nodeOf(sig, false) as ComputedNode | StateNode
      let cursor = node.deps
      while (cursor !== undefined && cursor.dep !== target)
        cursor = cursor.nextDep
      if (cursor !== undefined) {
        changeWatched(target, -1)
        state.unlink!(cursor, node)
      }
    }
  }

  watch(...signals: AnySignal[]): void {
    const node = this.#node
    node.flags = FLAG_WATCHING
    for (const sig of signals) {
      const target = nodeOf(sig, false) as ComputedNode | StateNode
      let cursor = node.deps
      while (cursor !== undefined && cursor.dep !== target)
        cursor = cursor.nextDep
      if (cursor !== undefined)
        continue
      if (target.kind === 'computed' && target.flags === FLAG_NONE)
        target.flags = FLAG_PENDING
      changeWatched(target, 1)
      link(target, node, state.cycle)
    }
  }
}

const untrack = <T>(cb: () => T): T => {
  const prev = state.activeComputed
  state.activeComputed = undefined
  try {
    return cb()
  }
  finally {
    state.activeComputed = prev
  }
}

const currentComputed = (): Computed<unknown> | undefined => state.activeComputed?.owner

const hasSinks = (signal: unknown): boolean => (nodeOf(signal, false) as ComputedNode | StateNode).watchCount > 0

const hasSources = (signal: unknown): boolean => nodeOf(signal, true).deps !== undefined

const introspectSources = (signal: unknown): AnySignal[] => {
  const sources: AnySignal[] = []
  let cursor = nodeOf(signal, true).deps
  while (cursor !== undefined) {
    sources.push((cursor.dep as ComputedNode | StateNode).owner)
    cursor = cursor.nextDep
  }
  return sources
}

const introspectSinks = (signal: unknown): (Computed<unknown> | Watcher)[] => {
  const sinks: (Computed<unknown> | Watcher)[] = []
  let cursor = (nodeOf(signal, false) as ComputedNode | StateNode).subs
  while (cursor !== undefined) {
    sinks.push((cursor.sub as ComputedNode | WatcherNode).owner)
    cursor = cursor.nextSub
  }
  return sinks
}

const isState = (value: unknown): value is State<unknown> => value instanceof State

const isComputed = (value: unknown): value is Computed<unknown> => value instanceof Computed

/* eslint-disable ts/no-namespace, ts/no-redeclare -- type-only namespace merging with the Signal value, mirroring the official polyfill; emits no runtime code */
export namespace Signal {
  export interface Computed<T> {
    get: () => T
  }

  export interface State<T> {
    get: () => T
    set: (value: T) => void
  }

  export namespace subtle {
    export interface Watcher {
      getPending: () => Computed<unknown>[]
      unwatch: (...signals: AnySignal[]) => void
      watch: (...signals: AnySignal[]) => void
    }
  }
}

export const Signal = {
  Computed,
  isComputed,
  isState,
  State,
  subtle: {
    currentComputed,
    hasSinks,
    hasSources,
    introspectSinks,
    introspectSources,
    untrack,
    unwatched: unwatchedSymbol,
    watched: watchedSymbol,
    Watcher,
  },
} as const
/* eslint-enable ts/no-namespace, ts/no-redeclare */
