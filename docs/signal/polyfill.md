# TC39 polyfill

Import `Signal` from `@hypx/signal` for the TC39 Signals proposal API (`Signal.State`, `Signal.Computed`, and `Signal.subtle.Watcher`). The `@hypx/signal/polyfill` entry point additionally assigns it to `globalThis.Signal` on import. The polyfill is the package's only implementation (~2.2 KB gzip).

```ts
import { Signal } from '@hypx/signal/polyfill'

const count = new Signal.State(1)
const doubled = new Signal.Computed(() => count.get() * 2)

console.log(doubled.get())

count.set(2)
console.log(doubled.get())
```

## Options

Pass an options object as the second argument to `Signal.State` or `Signal.Computed`. The `equals` option replaces the default `Object.is` comparison. The `Signal.subtle.watched` and `Signal.subtle.unwatched` symbol-keyed callbacks run when the first watcher connects upstream and when the last watcher disconnects.

```ts
import { Signal } from '@hypx/signal/polyfill'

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

## Watcher

Pass a notify callback to `Signal.subtle.Watcher`. Call `watch()` with the signals to observe. The watcher notifies once per change. Read the pending computed values with `getPending()`, then call `watch()` again with no arguments to rearm the watcher. Call `unwatch()` with a signal to stop observing that signal.

You cannot read or write signals inside a notify callback. The read throws an error.

```ts
import { Signal } from '@hypx/signal/polyfill'

const count = new Signal.State(1)
const doubled = new Signal.Computed(() => count.get() * 2)

const watcher = new Signal.subtle.Watcher(() => {
  console.log('changed')
})

watcher.watch(doubled)
console.log(doubled.get())

count.set(2)
console.log(watcher.getPending())

console.log(doubled.get())
watcher.watch()

count.set(3)
watcher.unwatch(doubled)
```

## Subtle helpers

`Signal.subtle` also exports helpers for computed values that are already running.

- `currentComputed()` returns the computed value that is running, or `undefined`.
- `untrack()` runs a callback with tracking turned off.
- `hasSources()` and `hasSinks()` report whether a computed value has dependencies, and whether a signal has subscribers.
- `introspectSources()` lists the signals a computed value reads.
- `introspectSinks()` lists the computed values and watchers that subscribe to a signal.

```ts
import { Signal } from '@hypx/signal/polyfill'

const first = new Signal.State(1)
const second = new Signal.State(10)
const sum = new Signal.Computed(() => first.get() + Signal.subtle.untrack(() => second.get()))

console.log(sum.get())
console.log(Signal.subtle.hasSources(sum))
console.log(Signal.subtle.introspectSources(sum))
console.log(Signal.subtle.introspectSinks(first))
```
