import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/index.ts'
import type { Context, SidebarWebPeer, SidebarWebRoute, SidebarHttpResponse } from '../src/context-types.ts'
vi.mock('../src/native-sidechat.ts', () => ({ buildNativeSidechatApi: () => ({ 'sidechat.start': async (payload: unknown) => payload }) }))
const cleanup: (() => void)[] = []
afterEach(() => { while (cleanup.length > 0) cleanup.pop()!() })
function harness(rejected: boolean | 401 | 403 | 'throw' = false, mode: 'admit' | 'legacy' = 'admit') {
  const routes: SidebarWebRoute[] = []
  const upgrades: string[] = []
  const connection = mode === 'admit'
    ? { admit: () => { if (rejected === 'throw') throw new Error('auth failed'); return rejected ? { rejection: rejected === 401 ? 401 : 403 } : { peer: {} } } }
    : { requestRejection: () => rejected ? (rejected === 401 ? 401 : 403) : undefined }
  apply({
    effect: (callback: () => (() => void)) => { cleanup.push(callback()); return () => {} },
    connection,
    webServer: {
      register: (route: SidebarWebRoute) => { routes.push(route); return () => {} },
      registerUpgrade: (route: { path: string }) => { upgrades.push(route.path); return () => {} },
    },
  } as unknown as Context)
  return {
    routes, upgrades,
    async request(method: string, verb = 'POST', peer?: SidebarWebPeer) {
      let status = 0; let body: unknown
      const req = { method: verb, headers: {}, url: `/side-chat/api/${method}`, async *[Symbol.asyncIterator]() { yield '{"sessionId":"main"}' } }
      const res = { writeHead: (code: number) => { status = code }, end: (value: string) => { body = JSON.parse(value) } } as SidebarHttpResponse
      await routes[0]!.handler(req, res, peer)
      return { status, body }
    },
  }
}
describe('side chat only host surface', () => {
  it('mounts only lifetime routes and leaves streaming to the native Session transport', async () => {
    const host = harness()
    expect(inject).toContain('connection:authentication')
    expect(host.routes.map(route => route.path)).toEqual(['/side-chat/api'])
    expect(host.routes[0]?.auth).toBe('required')
    expect(host.upgrades).toEqual([])
    expect(await host.request('sidechat.start')).toEqual({ status: 200, body: { ok: true, value: { sessionId: 'main' } } })
    for (const name of ['fs.write', 'fs.tree', 'git.commit', 'settings.update', 'constructor', 'toString', '../sidechat.start']) {
      expect((await host.request(name)).status).toBe(404)
    }
  })
  it('preserves host authentication and HTTP method checks', async () => {
    expect((await harness(403, 'admit').request('sidechat.start')).status).toBe(403)
    expect((await harness(401, 'admit').request('sidechat.start')).status).toBe(401)
    expect((await harness(true, 'legacy').request('sidechat.start')).status).toBe(403)
    expect((await harness('throw', 'admit').request('sidechat.start')).status).toBe(500)
    expect((await harness('throw', 'admit').request('sidechat.start', 'POST', { principal: { kind: 'owner' } })).status).toBe(200)
    expect((await harness(false, 'admit').request('sidechat.start', 'POST', { principal: { kind: 'guest' } })).status).toBe(403)
    expect((await harness().request('sidechat.start', 'GET')).status).toBe(405)
  })
})
