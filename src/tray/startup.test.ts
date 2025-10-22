import { test, expect } from '@playwright/test'
import { startSysTrayWithRecovery } from './startup.js'

function makeEacces(path?: string) {
  const err: any = new Error('EACCES')
  err.code = 'EACCES'
  if (path) err.path = path
  return err
}

test.describe('Tray startup recovery', () => {
  const helperPath = '/home/user/.cache/node-systray/2.1.4/tray_linux_release'

  test('chmod +x then retry on first EACCES with path', () => {
    let calls = 0
    const chmodCalls: string[] = []

    const create = (_opts: any) => {
      calls++
      if (calls === 1) throw makeEacces(helperPath)
      return { ok: true }
    }

    const fs = {
      chmodSync: (p: string, _mode: number) => { chmodCalls.push(p) },
      rmSync: (_p: string, _opts: any) => {},
    } as any

    const os = {
      homedir: () => '/home/user',
      tmpdir: () => '/tmp',
    } as any

    const env: any = {}

    const inst = startSysTrayWithRecovery(
      create,
      { menu: { icon: '', title: 't', tooltip: 't', items: [] }, copyDir: true, debug: false },
      { fs, os, env, log: () => {} }
    )

    expect(inst).toBeTruthy()
    expect(calls).toBe(2)
    expect(chmodCalls).toContain(helperPath)
  })

  test('relocate cache and retry when chmod retry still EACCES; respect TRAY_CACHE_DIR', () => {
    let calls = 0
    const rmCalls: string[] = []

    const create = (_opts: any) => {
      calls++
      if (calls <= 2) throw makeEacces(helperPath)
      return { ok: true }
    }

    const fs = {
      chmodSync: (_p: string, _mode: number) => {},
      rmSync: (p: string, _opts: any) => { rmCalls.push(p) },
    } as any

    const os = {
      homedir: () => '/home/user',
      tmpdir: () => '/tmp',
    } as any

    const env: any = { TRAY_CACHE_DIR: '/exec-cache' }

    const inst = startSysTrayWithRecovery(
      create,
      { menu: { icon: '', title: 't', tooltip: 't', items: [] }, copyDir: true, debug: false },
      { fs, os, env, log: () => {} }
    )

    expect(inst).toBeTruthy()
    expect(calls).toBe(3)
    expect(env.XDG_CACHE_HOME).toBe('/exec-cache')
    expect(rmCalls).toContain('/home/user/.cache/node-systray')
    expect(rmCalls).toContain('/exec-cache/node-systray')
  })

  test('after relocation, if still EACCES, prints guidance and throws', () => {
    let calls = 0
    const logs: string[] = []

    const create = (_opts: any) => {
      calls++
      throw makeEacces(helperPath)
    }

    const fs = {
      chmodSync: (_p: string, _mode: number) => {},
      rmSync: (_p: string, _opts: any) => {},
    } as any

    const os = {
      homedir: () => '/home/user',
      tmpdir: () => '/tmp',
    } as any

    const env: any = { TRAY_CACHE_DIR: '/exec-cache' }

    expect(() => startSysTrayWithRecovery(
      create,
      { menu: { icon: '', title: 't', tooltip: 't', items: [] }, copyDir: true, debug: false },
      { fs, os, env, log: (...a: any[]) => logs.push(a.join(' ')) }
    )).toThrow()

    expect(calls).toBeGreaterThanOrEqual(3)
    expect(logs.join('\n')).toMatch(/Relocating systray cache to:/)
    expect(logs.join('\n')).toMatch(/Failed to start system tray due to EACCES/)
  })
})
