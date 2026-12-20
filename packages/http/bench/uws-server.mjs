import process from 'node:process'

import { Buffer } from 'node:buffer'

import uWS from 'uWebSockets.js'

const app = uWS.App()
  .get('/', (res) => {
    res.cork(() => {
      res.writeHeader('content-type', 'text/plain; charset=utf-8')
      res.end('Hi')
    })
  })
  .get('/id/:id', (res, req) => {
    const id = req.getParameter(0)
    const name = req.getQuery('name')
    res.cork(() => {
      res.writeHeader('content-type', 'text/plain; charset=utf-8')
      res.writeHeader('x-powered-by', 'benchmark')
      res.end(`${id} ${name}`)
    })
  })
  .post('/json', (res) => {
    let aborted = false
    let buffer
    res.onAborted(() => {
      aborted = true
    })
    res.onData((chunk, isLast) => {
      const part = Buffer.from(chunk)
      buffer = buffer
        ? Buffer.concat([buffer, part])
        : part
      if (isLast && !aborted) {
        const parsed = JSON.parse(buffer.toString('utf8'))
        res.cork(() => {
          res.writeHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(parsed))
        })
      }
    })
  })

app.listen('127.0.0.1', 0, (token) => {
  if (!token) {
    process.stderr.write('uWebSockets.js failed to listen\n')
    process.exit(1)
  }
  const port = uWS.us_socket_local_port(token)
  process.stdout.write(`${port}\n`)
})
