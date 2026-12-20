import type { Layer } from '../index.js'

import { slicePath } from '../radix.js'

export interface LogEntry {
  readonly durationMs: number
  readonly method: string
  readonly path: string
  readonly status: number
}

export type LogSink = (entry: LogEntry) => void

const defaultSink: LogSink = ({ durationMs, method, path, status }) => {
  // eslint-disable-next-line no-console -- Default logger sink writes to console
  console.log(`${method} ${path} ${status} ${durationMs.toFixed(2)}ms`)
}

export const logger = (sink: LogSink = defaultSink): Layer =>
  async (req, next) => {
    const start = performance.now()
    const res = await next(req)
    sink({
      durationMs: performance.now() - start,
      method: req.method,
      path: slicePath(req.url),
      status: res.status,
    })
    return res
  }
