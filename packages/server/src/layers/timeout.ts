import type { Layer } from '../index.js'

export type TimeoutHandler = (req: Request) => Promise<Response> | Response

const defaultTimeoutResponse = (): Response =>
  new Response('Gateway Timeout', { status: 504 })

export const timeout = (ms: number, onTimeout: TimeoutHandler = defaultTimeoutResponse): Layer =>
  async (req, next) => {
    let timerId: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<Response>((resolve) => {
      timerId = globalThis.setTimeout(() => {
        resolve(onTimeout(req))
      }, ms)
    })
    const resultPromise = Promise.resolve(next(req))
    // Swallow rejections that arrive after the timeout has already won,
    // so a late handler failure cannot become an unhandled rejection.
    resultPromise.catch(() => {})
    try {
      return await Promise.race([
        resultPromise,
        timeoutPromise,
      ])
    }
    finally {
      if (timerId !== undefined)
        globalThis.clearTimeout(timerId)
    }
  }
