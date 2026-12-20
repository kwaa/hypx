# @hypx/signal

`@hypx/signal` is a polyfill for the [TC39 Signals proposal](https://github.com/tc39/proposal-signals), built on the [alien-signals](https://github.com/stackblitz/alien-signals) reactive system: `Signal.State` holds a writable value, `Signal.Computed` derives a value from other signals, and `Signal.subtle.Watcher` observes changes. It conforms to the upstream `signal-polyfill` test suite and is faster than it across standard reactivity workloads. See [Benchmarks](./benchmarks.md) for numbers.

## Install

```sh
pnpm add @hypx/signal
```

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

## Effects with Watcher

There is no `effect()` in the proposal. Observe signals with `Signal.subtle.Watcher`: call `watch()` with the signals to observe. Reading or writing signals inside the notify callback throws, so schedule the reads with `queueMicrotask`: read pending computed values via `getPending()`, then call `watch()` again with no arguments to rearm. See the [TC39 polyfill page](./polyfill.md) for options, the watcher contract, and subtle helpers.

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
