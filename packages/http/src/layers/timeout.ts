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
    try {
      return await Promise.race([
        Promise.resolve(next(req)),
        timeoutPromise,
      ])
    }
    finally {
      if (timerId !== undefined)
        globalThis.clearTimeout(timerId)
    }
  }
