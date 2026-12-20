import type { Computed } from '../src/polyfill.js'

import { describe, expect, it, vi } from 'vitest'

import { Signal } from '../src/polyfill.js'

describe('@hypx/signal/polyfill (TC39-like)', () => {
  it('supports State and lazy Computed with custom equals', () => {
    const count = new Signal.State(1)
    const parity = new Signal.Computed(() => count.get() % 2 === 0)
    const labelCalls = vi.fn(() => (parity.get()
      ? 'even'
      : 'odd'))
    const label = new Signal.Computed(labelCalls)

    expect(labelCalls).toHaveBeenCalledTimes(0)
    expect(label.get()).toBe('odd')
    expect(labelCalls).toHaveBeenCalledTimes(1)

    count.set(3)
    expect(label.get()).toBe('odd')
    expect(labelCalls).toHaveBeenCalledTimes(1)

    count.set(4)
    expect(label.get()).toBe('even')
    expect(labelCalls).toHaveBeenCalledTimes(2)

    const user = new Signal.State(
      { id: 1, name: 'a' },
      {
        equals: (a, b) => a.id === b.id,
      },
    )
    const userSpy = vi.fn(() => user.get().name)
    const userName = new Signal.Computed(userSpy)
    expect(userName.get()).toBe('a')

    user.set({ id: 1, name: 'ignored' })
    expect(userName.get()).toBe('a')
    expect(userSpy).toHaveBeenCalledTimes(1)

    user.set({ id: 2, name: 'b' })
    expect(userName.get()).toBe('b')
    expect(userSpy).toHaveBeenCalledTimes(2)
  })

  it('implements pull-based Watcher notify, re-arming, and getPending', () => {
    const a = new Signal.State(1)
    const double = new Signal.Computed(() => a.get() * 2)

    const notify = vi.fn()
    const watcher = new Signal.subtle.Watcher(notify)
    watcher.watch(double)

    expect(double.get()).toBe(2)
    expect(notify).toHaveBeenCalledTimes(0)

    a.set(2)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(watcher.getPending()).toEqual([double])

    // Subsequent writes before re-arming do not re-fire notify
    a.set(3)
    expect(notify).toHaveBeenCalledTimes(1)

    // Reading clears dirty/pending and re-arming allows next notification
    expect(double.get()).toBe(6)
    expect(watcher.getPending()).toEqual([])
    watcher.watch()

    a.set(4)
    expect(notify).toHaveBeenCalledTimes(2)
    expect(double.get()).toBe(8)

    watcher.unwatch(double)
    watcher.watch()
    a.set(5)
    expect(notify).toHaveBeenCalledTimes(2)
  })

  it('fires watched and unwatched lifecycle callbacks', () => {
    const watched = vi.fn()
    const unwatched = vi.fn()
    const s = new Signal.State(0, { unwatched, watched })
    const watcher = new Signal.subtle.Watcher(() => {})

    expect(watched).toHaveBeenCalledTimes(0)
    watcher.watch(s)
    expect(watched).toHaveBeenCalledTimes(1)
    expect(Signal.subtle.hasSinks(s)).toBe(true)

    watcher.unwatch(s)
    expect(unwatched).toHaveBeenCalledTimes(1)
    expect(Signal.subtle.hasSinks(s)).toBe(false)
  })

  it('forbids reading or writing signals inside Watcher notify callback', () => {
    const s = new Signal.State(0)
    const watcher = new Signal.subtle.Watcher(() => {
      s.get()
    })
    watcher.watch(s)

    expect(() => s.set(1)).toThrow('Watcher notify callback')
  })

  it('supports untrack, currentComputed, and graph introspection', () => {
    const a = new Signal.State(1)
    const b = new Signal.State(10)
    let captured: Computed<unknown> | undefined

    const c: Computed<number> = new Signal.Computed(() => {
      captured = Signal.subtle.currentComputed()
      return a.get() + Signal.subtle.untrack(() => b.get())
    })

    expect(Signal.subtle.currentComputed()).toBeUndefined()
    expect(c.get()).toBe(11)
    expect(captured).toBe(c)
    expect(Signal.subtle.hasSources(c)).toBe(true)
    expect(Signal.subtle.introspectSources(c)).toEqual([a])
    expect(Signal.subtle.introspectSinks(a)).toEqual([c])
    expect(Signal.subtle.introspectSinks(b)).toEqual([])
  })
})

describe('options inference', () => {
  it('infers equals parameter types from the value and getter', () => {
    const state = new Signal.State(10, {
      equals: (a, b) => Math.abs(a - b) < 1,
    })
    const doubled = new Signal.Computed(() => state.get() * 2, {
      equals: (a, b) => Math.abs(a - b) < 10,
    })

    expect(doubled.get()).toBe(20)
    state.set(10.5)
    expect(state.get()).toBe(10)
    expect(doubled.get()).toBe(20)
    state.set(20)
    expect(doubled.get()).toBe(40)
  })
})
