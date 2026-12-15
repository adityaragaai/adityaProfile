import { existsSync } from 'node:fs'
import { Readable } from 'node:stream'
import { loadEnv } from 'vite'

// On Vercel, files in api/ run as serverless functions. `vite dev` knows nothing about
// them, so this runs /api/<name> from api/<name>.js locally, with keys from .env.local.
// Development only: production builds never use it.
export function apiDevServer() {
  return {
    name: 'api-dev-server',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.envDir, ['GEMINI_', 'MONGODB_'])
      for (const [key, value] of Object.entries(env)) process.env[key] ??= value

      server.middlewares.use('/api', async (req, res, next) => {
        const name = req.url.match(/^\/([a-z-]+)(?:\?|$)/)?.[1]
        if (!name || !existsSync(`${server.config.root}/api/${name}.js`)) {
          res.statusCode = 404
          return res.end()
        }
        try {
          const handler = (await server.ssrLoadModule(`/api/${name}.js`))[req.method]
          if (!handler) {
            res.statusCode = 405
            return res.end()
          }
          const response = await handler(
            new Request(`http://localhost/api${req.url}`, {
              method: req.method,
              headers: req.headers,
              ...(req.method === 'GET' ? {} : { body: Readable.toWeb(req), duplex: 'half' }),
            }),
          )
          res.writeHead(response.status, Object.fromEntries(response.headers))
          if (!response.body) return res.end()
          const body = Readable.fromWeb(response.body)
          res.on('close', () => body.destroy()) // browser left: cancel the reply
          body.on('error', () => res.destroy())
          body.pipe(res)
        } catch (error) {
          next(error)
        }
      })
    },
  }
}
