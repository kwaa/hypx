# @hypx/signal

A fast, conformant [TC39 Signals](https://github.com/tc39/proposal-signals) polyfill for TypeScript, built on the [alien-signals](https://github.com/stackblitz/alien-signals) reactive system (bundled into published builds).

## Install

```sh
pnpm add @hypx/signal
```

## Usage

```ts
import { Signal } from '@hypx/signal'

const count = new Signal.State(1)
const doubled = new Signal.Computed(() => count.get() * 2)

console.log(doubled.get())

count.set(2)
console.log(doubled.get())
```

Use `Signal.subtle.Watcher` to observe changes, and the `Signal.subtle` helpers (`untrack`, `currentComputed`, `hasSinks`, `hasSources`, `introspectSinks`, `introspectSources`) for fine-grained reactivity graphs.

## Documentation

See the [`@hypx/signal` guide](https://hypx.writable.stream/signal/) for details and benchmarks.

## License

MIT
