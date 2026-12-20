import { Signal as _Signal } from './signal.js'

export * from './signal.js'

declare global {
  // eslint-disable-next-line vars-on-top -- ambient global declaration, not a variable initializer
  var Signal: typeof _Signal
}

// eslint-disable-next-line @masknet/no-top-level -- filling globalThis.Signal is this entry's purpose
if (!('Signal' in globalThis))
  globalThis.Signal = _Signal
