import osModule from 'node:os'
import path from 'node:path'
import fsModule from 'node:fs'

export function isEacces(err: any) {
  return !!(err && (err.code === 'EACCES' || /EACCES/.test(String(err))))
}

function guidance(pathHint?: string) {
  const hint = pathHint ? `\n  chmod +x ${pathHint}` : ''
  return (
    'Failed to start system tray due to EACCES (permission denied).\n' +
    'Suggested fixes:\n' +
    `  1) Clear systray cache and retry:\n     rm -rf ~/.cache/node-systray\n     bun run tray\n` +
    `  2) If your cache is on a noexec mount, move cache and retry:\n     export XDG_CACHE_HOME="$HOME/.local/share/cache"\n     rm -rf ~/.cache/node-systray "$XDG_CACHE_HOME"/node-systray\n     bun run tray\n` +
    `  3) Ensure tray libs are installed (Debian/Ubuntu):\n     sudo apt-get update && sudo apt-get install -y libayatana-appindicator3-1 libappindicator3-1\n` +
    `  4) Ensure a GUI session is active (DISPLAY or WAYLAND_DISPLAY set).\n` +
    `  5) Manually make helper executable if present:${hint}\n`
  )
}

export interface StartDeps {
  fs?: typeof fsModule
  os?: typeof osModule
  env?: NodeJS.ProcessEnv
  log?: (...args: any[]) => void
}

export interface CreateOptions {
  menu: { icon: string, title: string, tooltip: string, items: any[] }
  debug?: boolean
  copyDir?: boolean
}

// Attempts to start SysTray with chmod+retry and cache relocation on EACCES.
// The `create` factory should construct and return a SysTray instance.
export function startSysTrayWithRecovery(
  create: (opts: CreateOptions) => any,
  createOpts: CreateOptions,
  deps: StartDeps = {}
) {
  const fs = deps.fs ?? fsModule
  const os = deps.os ?? osModule
  const env = deps.env ?? process.env
  const log = deps.log ?? console.error

  // Attempt 1
  try {
    return create(createOpts)
  } catch (err: any) {
    if (!isEacces(err)) throw err

    // Try chmod +x if we have a path
    if (err?.path) {
      try {
        log('Tray helper not executable, attempting to chmod +x:', err.path)
        fs.chmodSync(err.path, 0o755)
      } catch (chmodErr) {
        log('Failed to chmod tray helper:', String(chmodErr))
      }
    }

    // Attempt 2 (after chmod)
    try {
      return create(createOpts)
    } catch (err2: any) {
      if (!isEacces(err2)) throw err2

      // Attempt 3: Relocate cache and retry
      const home = os.homedir?.() || env.HOME || ''
      const defaultCache = path.join(home || '', '.cache', 'node-systray')

      // Preferred relocation root
      const relocationRoot = env.TRAY_CACHE_DIR || env.XDG_RUNTIME_DIR || env.TMPDIR || os.tmpdir?.() || path.join(home || '', '.local', 'share', 'cache')

      const targetCacheHome = relocationRoot
      env.XDG_CACHE_HOME = targetCacheHome

      // Clear caches to force re-extract
      try { fs.rmSync(defaultCache, { recursive: true, force: true }) } catch {}
      try { fs.rmSync(path.join(targetCacheHome, 'node-systray'), { recursive: true, force: true }) } catch {}

      log('Relocating systray cache to:', targetCacheHome)

      try {
        return create(createOpts)
      } catch (err3: any) {
        if (isEacces(err3)) {
          const hintPath = err3?.path || err?.path
          log(guidance(hintPath))
        }
        throw err3
      }
    }
  }
}
