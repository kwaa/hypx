# Runtime adapters

## Bun adapter

Import `serve` from `@hypx/server/bun` to run the router with `Bun.serve`. The adapter compiles static routes and `:param` routes into Bun's native routes table. Wildcard routes and `all` routes fall through to `fetch`.

```ts
import { router, text } from '@hypx/server'
import { serve } from '@hypx/server/bun'

const app = router().get('/', () => text('Hi'))

serve(app, { port: 3000 })
```

Use `toBunServe(app)` when you want the config without starting a server. It returns an object with `fetch` and `routes` that you pass to `Bun.serve`. Routes written as `{param}` convert to Bun's `:param` syntax. A static `Response` handler on a single `GET` route passes through as the route value.

```ts
import type { BunServeConfig } from '@hypx/server/bun'

import { router, text } from '@hypx/server'
import { toBunServe } from '@hypx/server/bun'

const app = router().get('/', () => text('Hi'))

const config: BunServeConfig = toBunServe(app)
console.log(Object.keys(config.routes))
```

## Node adapter

Import `serve` from `@hypx/server/node` to run the router on `node:http`. The default port is `3000`. Pass `hostname` to bind a specific interface.

```ts
import { router, text } from '@hypx/server'
import { serve } from '@hypx/server/node'

const app = router().get('/', () => text('Hi'))

serve(app, { hostname: '127.0.0.1', port: 3000 })
```

Use `toNodeHandler(app)` when you already have a `node:http` server. It returns a request listener you pass to `createServer`.

```ts
import { createServer } from 'node:http'

import { router, text } from '@hypx/server'
import { toNodeHandler } from '@hypx/server/node'

const app = router().get('/', () => text('Hi'))

const server = createServer(toNodeHandler(app))
server.listen(3000)
```

The Node adapter installs a lazy `Response` as the global `Response` by default. This skips an allocation for string and `Uint8Array` bodies. Pass `overrideGlobalResponse: false` to `serve()` or `toNodeHandler()` when you do not want the global replaced.

```ts
import { router, text } from '@hypx/server'
import { serve } from '@hypx/server/node'

const app = router().get('/', () => text('Hi'))

serve(app, { overrideGlobalResponse: false, port: 3000 })
```
