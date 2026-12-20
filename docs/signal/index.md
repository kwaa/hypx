# @hypx/signal

`@hypx/signal` is a polyfill for the [TC39 Signals proposal](https://github.com/tc39/proposal-signals), built on the [alien-signals](https://github.com/stackblitz/alien-signals) reactive system: `Signal.State` holds a writable value, `Signal.Computed` derives a value from other signals, and `Signal.subtle.Watcher` observes changes. It conforms to the upstream `signal-polyfill` test suite and is faster than it across standard reactivity workloads. See [Benchmarks](./benchmarks.md) for numbers.

## Install

```sh
pnpm add @hypx/signal
```

Requires an ESM project (`"type": "module"`); runs in browsers, Node.js, Bun, and Deno.

## State and Computed

```ts
import { Signal } from '@hypx/signal'

const count = new Signal.State(1)
const doubled = new Signal.Computed(() => count.get() * 2)

console.log(doubled.get())

count.set(2)
console.log(doubled.get())
```

A computed value does not run until you read it. It runs again only when a dependency you read inside the getter changes and the new result differs from the previous one. Writes with an equal value do not notify subscribers.

## Options

Pass an options object as the second argument to `Signal.State` or `Signal.Computed`. The `equals` option replaces the default `Object.is` comparison. The `watched` and `unwatched` callbacks run when the first watcher connects upstream and when the last watcher disconnects; pass them either as plain `watched:`/`unwatched:` properties or under the `Signal.subtle.watched` / `Signal.subtle.unwatched` symbol keys.

```ts
import { Signal } from '@hypx/signal'

interface User {
  id: number
  name: string
}

const user = new Signal.State<User>({ id: 1, name: 'a' }, {
  equals: (a, b) => a.id === b.id,
})
const name = new Signal.Computed(() => user.get().name)

console.log(name.get())

user.set({ id: 1, name: 'ignored' })
console.log(name.get())

user.set({ id: 2, name: 'b' })
console.log(name.get())
```

## Effects with Watcher

There is no `effect()` in the proposal. Observe signals with `Signal.subtle.Watcher`: call `watch()` with the signals to observe. The watcher notifies once per change. Reading or writing signals inside the notify callback throws, so schedule the reads with `queueMicrotask`: read pending computed values via `getPending()`, then call `watch()` again with no arguments to rearm the watcher. Call `unwatch()` with a signal to stop observing that signal, or poll `getPending()` outside the callback.

```ts
import { Signal } from '@hypx/signal'

const count = new Signal.State(1)
const doubled = new Signal.Computed(() => count.get() * 2)

const watcher = new Signal.subtle.Watcher(() => {
  queueMicrotask(() => {
    for (const pending of watcher.getPending())
      console.log(pending.get())
    watcher.watch()
  })
})

watcher.watch(doubled)
console.log(doubled.get())
count.set(2)
```

## Subtle helpers

`Signal.subtle` also exports helpers for computed values that are already running.

- `currentComputed()` returns the computed value that is running, or `undefined`.
- `untrack()` runs a callback with tracking turned off.
- `hasSources()` and `hasSinks()` report whether a computed value has dependencies, and whether a signal has watchers upstream.
- `introspectSources()` lists the signals a computed value reads.
- `introspectSinks()` lists the computed values and watchers that subscribe to a signal.

```ts
import { Signal } from '@hypx/signal'

const first = new Signal.State(1)
const second = new Signal.State(10)
const sum = new Signal.Computed(() => first.get() + Signal.subtle.untrack(() => second.get()))

console.log(sum.get())
console.log(Signal.subtle.hasSources(sum))
console.log(Signal.subtle.introspectSources(sum))
console.log(Signal.subtle.introspectSinks(first))
```

`Signal.isState(value)` and `Signal.isComputed(value)` are type guards for values of unknown type. Both entry points also export `State`, `Computed`, and `Watcher` as named exports if you prefer them over the `Signal` namespace.

## Polyfill entry point

Importing `@hypx/signal/polyfill` instead of `@hypx/signal` additionally assigns the namespace to `globalThis.Signal` on import, unless a native implementation is already present. Both entries share one implementation: the classes are the same objects in either entry, so mixing imports is safe.
