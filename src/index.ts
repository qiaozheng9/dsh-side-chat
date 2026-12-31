/** Side-chat-only host. No filesystem, Git, task, terminal or settings routes. */
import type { Context } from './context-types.ts'
import { buildNativeSidechatApi } from './native-sidechat.ts'
import { readJsonBody, SidebarError, writeError, writeJson, writeOk } from './wire.ts'

export const name = 'dsh-side-chat'
export const inject = ['webServer', 'sessions', 'sessionPersistence', 'connection', 'connection:authentication']

export function apply(ctx: Context): void {
  const api = buildNativeSidechatApi(ctx)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/side-chat/api',
    auth: 'required',
    handler: async (req, res, peer) => {
      try {
        if (peer !== undefined) {
          if (peer.principal?.kind !== undefined && peer.principal.kind !== 'owner') {
            writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } })
            return
          }
        } else {
          const admission = ctx.connection.admit?.(req)
          const rejection = admission !== undefined
            ? ('rejection' in admission ? admission.rejection : undefined)
            : ctx.connection.requestRejection?.(req)
          if (rejection !== undefined) {
            const status = rejection === 401 ? 401 : 403
            const code = status === 401 ? 'unauthorized' : 'forbidden'
            writeJson(res, status, { ok: false, error: { code, message: code } })
            return
          }
        }
        if (req.method !== 'POST') {
          writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } })
          return
        }
        const method = new URL(req.url ?? '/', 'http://dsh.internal').pathname.slice('/side-chat/api/'.length)
        if (!Object.hasOwn(api, method)) throw new SidebarError('not-found', 'unknown side chat method', 404)
        const handler = api[method as keyof typeof api] as (payload: unknown) => Promise<unknown>
        writeOk(res, await handler(await readJsonBody(req, method === 'sidechat.prompt' ? 24 << 20 : undefined)))
      } catch (error) {
        writeError(res, error)
      }
    },
  }), 'sidechat: API')
}
