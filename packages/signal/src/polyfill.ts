import { Signal } from './signal.js'

export * from './signal.js'

declare global {
  interface GlobalThis {
    Signal: typeof Signal
  }
}

// eslint-disable-next-line @masknet/no-top-level -- filling globalThis.Signal is this entry's purpose
Object.assign(globalThis, { Signal })
