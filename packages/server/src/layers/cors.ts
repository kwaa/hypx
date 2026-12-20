import type { CorsOptions } from 'cors-edge'

import type { Layer } from '../index.js'

import { createCors } from 'cors-edge'

export type { CorsOptions } from 'cors-edge'

export const cors = (options?: CorsOptions): Layer => {
  const applyCors = createCors(options)
  return async (req, next) => {
    if (req.method === 'OPTIONS')
      return applyCors(req, new Response(null, { status: 204 }))
    return applyCors(req, await next(req))
  }
}
