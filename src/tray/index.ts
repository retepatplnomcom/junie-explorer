import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { buildMenu, handleAction, MenuItem } from './menu.js'
import { startSysTrayWithRecovery } from './startup.js'
import { TrayLogBuffer } from './trayLogs.js'
import { startTrayDebugServer } from './debugServer.js'

async function dynamicImportSystray(): Promise<any> {
  try {
    // systray2 is optional; instruct user if missing
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = await import('systray2')
    return mod?.default ?? mod
  } catch (e) {
    console.error('Tray dependency "systray2" is not installed. Install it with: bun add systray2')
    process.exit(1)
  }
}

function readIconBase64(): string {
  const iconPath = path.resolve(process.cwd(), 'public', 'icons', 'favicon.png')
  if (fs.existsSync(iconPath)) {
    return fs.readFileSync(iconPath).toString('base64')
  }
  return ''
}

function openInBrowser(url: string) {
  const platform = os.platform()
  if (platform === 'darwin') {
    spawn('open', [url], { stdio: 'ignore', detached: true }).unref()
  } else if (platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref()
  } else {
    spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref()
  }
}

async function isServerRunning(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/admin/projects`)
    return res.ok
  } catch {
    return false
  }
}

async function launchServerAndCapture(logs: TrayLogBuffer): Promise<{ child: any }> {
  logs.append('tray', 'Launching Junie Explorer server (bun run dev) ...')
  const child = spawn('bun', ['run', 'dev'], { stdio: ['ignore', 'pipe', 'pipe'], detached: false })
  child.stdout?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line) logs.append('server:out', line)
    }
  })
  child.stderr?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line) logs.append('server:err', line)
    }
  })
  child.on('exit', (code: number, signal: string) => {
    logs.append('tray', `Server process exited code=${code} signal=${signal}`)
  })
  return { child }
}

function toSysTrayItems(items: MenuItem[]): any[] {
  return items.map(i => ({
    title: i.title,
    tooltip: i.title,
    checked: false,
    enabled: i.enabled !== false,
    // @ts-ignore nested items for systray
    items: i.items ? toSysTrayItems(i.items) : undefined,
  }))
}

function flattenAll(items: MenuItem[], acc: MenuItem[] = []): MenuItem[] {
  for (const i of items) {
    acc.push(i)
    if (i.items) flattenAll(i.items, acc)
  }
  return acc
}

async function main() {
  // On Linux, proactively steer systray cache to an exec-enabled location before importing
  if (os.platform() === 'linux') {
    const prefer = process.env.TRAY_CACHE_DIR || process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || path.join(os.homedir(), '.local', 'share', 'cache')
    if (!process.env.XDG_CACHE_HOME) process.env.XDG_CACHE_HOME = prefer
  }

  const SysTray = await dynamicImportSystray()
  const port = process.env.PORT || 3000
  const baseUrl = process.env.BASE_URL || `http://localhost:${port}`

  const icon = readIconBase64()

  // Start tray debug server and buffer
  const trayLogs = new TrayLogBuffer(1000)
  const debugServer = await startTrayDebugServer(trayLogs)
  trayLogs.append('tray', `Tray Debug server listening on ${debugServer.url}`)

  let serverUp = await isServerRunning(baseUrl)

  let serverProcess: any | undefined
  enum ConfirmState { None, Start, Stop, Restart }
  let controlConfirm: ConfirmState = ConfirmState.None

  const controlMenu = (): MenuItem => {
    switch (controlConfirm as ConfirmState) {
      case ConfirmState.Start:
        return {
          title: 'JE Control',
          items: [
            { title: 'Confirm Start', action: 'confirmStart' },
            { title: 'Cancel', action: 'cancelConfirm' },
          ]
        }
      case ConfirmState.Stop:
        return {
          title: 'JE Control',
          items: [
            { title: 'Confirm Stop', action: 'confirmStop' },
            { title: 'Cancel', action: 'cancelConfirm' },
          ]
        }
      case ConfirmState.Restart:
        return {
          title: 'JE Control',
          items: [
            { title: 'Confirm Restart', action: 'confirmRestart' },
            { title: 'Cancel', action: 'cancelConfirm' },
          ]
        }
      default:
        return {
          title: 'JE Control',
          items: [
            { title: 'Select an action…', enabled: false, action: 'noop' },
            { title: 'Start', action: 'startServer', enabled: !serverUp && !serverProcess },
            { title: 'Stop', action: 'stopServer', enabled: !!serverProcess || serverUp },
            { title: 'Restart', action: 'restartServer', enabled: !!serverProcess || serverUp },
          ]
        }
    }
  }

  const buildRuntimeMenu = async () => {
    if (!serverUp) {
      // Minimal menu when server is not up yet
      const items: MenuItem[] = [
        { title: 'Open Debug Log…', action: 'openDebug' },
        controlMenu(),
        { title: 'Quit', action: 'quit' },
      ]
      return { items }
    }
    const built = await buildMenu({ baseUrl })
    const items: MenuItem[] = [ { title: 'Open Debug Log…', action: 'openDebug' }, controlMenu(), ...built.items ]
    return { items }
  }

  let menu = await buildRuntimeMenu()
  let indexMap = flattenAll(menu.items)

  // Respect TRAY_CACHE_DIR override up-front
  if (process.env.TRAY_CACHE_DIR && !process.env.XDG_CACHE_HOME) {
    process.env.XDG_CACHE_HOME = process.env.TRAY_CACHE_DIR
  }

  const create = (opts: any) => new SysTray(opts)

  let systray: any = startSysTrayWithRecovery(
    create,
    {
      menu: {
        icon,
        title: 'Junie Explorer',
        tooltip: 'Junie Explorer',
        items: toSysTrayItems(menu.items),
      },
      debug: false,
      copyDir: true,
    },
    { fs, os, env: process.env, log: console.error }
  )

  // Track when we last updated the menu to ignore spurious events right after open/update
  let lastMenuUpdate = Date.now()
  const updateMenu = (nextItems?: MenuItem[], nextIcon?: string) => {
    if (nextItems) {
      menu.items = nextItems
      indexMap = flattenAll(menu.items)
    }
    const payload = {
      type: 'update-menu',
      menu: {
        icon: nextIcon ?? icon,
        title: 'Junie Explorer',
        tooltip: 'Junie Explorer',
        items: toSysTrayItems(menu.items),
      }
    }
    lastMenuUpdate = Date.now()
    systray.sendAction(payload)
  }

  // Simple spinner animation while starting: toggle icon on/off
  let spinnerInterval: any | undefined
  const setIcon = (iconBase64: string) => {
    updateMenu(undefined, iconBase64)
  }

  await systray.onClick(async (action: any) => {
      // Log event for diagnostics and ignore events fired immediately after menu updates
      try {
          trayLogs.append('tray', `click: ${JSON.stringify(action)}`)
      } catch {
      }
      if (Date.now() - lastMenuUpdate < 200) return
      // systray2 seq_id maps to a pre-order traversal across ALL items (parents + children)
      const idx = action?.seq_id ?? -1
      const clicked = indexMap[idx]
      const selected = clicked && !clicked.items?.length ? clicked : undefined

      if (selected?.action === 'startServer') {
          if (serverProcess) return
          const {child} = await launchServerAndCapture(trayLogs)
          serverProcess = child
          openInBrowser(debugServer.url)
          if (!spinnerInterval) {
              let on = false
              spinnerInterval = setInterval(() => {
                  on = !on;
                  setIcon(on ? '' : icon)
              }, 300)
          }
          const poll = setInterval(async () => {
              serverUp = await isServerRunning(baseUrl)
              if (serverUp) {
                  clearInterval(poll)
                  if (spinnerInterval) {
                      clearInterval(spinnerInterval);
                      spinnerInterval = undefined;
                      setIcon(icon)
                  }
                  menu = await buildRuntimeMenu()
                  indexMap = flattenAll(menu.items)
                  systray.sendAction({
                      type: 'update-menu',
                      menu: {...systray.menu, items: toSysTrayItems(menu.items), icon}
                  })
              }
          }, 1000)
          return
      }

      if (selected?.action === 'stopServer') {
          trayLogs.append('tray', 'Stopping Junie Explorer…')
          if (serverProcess) {
              try {
                  serverProcess.kill('SIGTERM')
              } catch {
              }
              serverProcess = undefined
              serverUp = false
          } else if (await isServerRunning(baseUrl)) {
              try {
                  const headers: any = {}
                  if (process.env.JUNIE_ADMIN_TOKEN) headers['X-Admin-Token'] = process.env.JUNIE_ADMIN_TOKEN
                  await fetch(`${baseUrl}/api/admin/shutdown`, {method: 'POST', headers})
              } catch {
              }
              // Poll until down
              const pollDown = setInterval(async () => {
                  if (!(await isServerRunning(baseUrl))) {
                      clearInterval(pollDown)
                      menu = await buildRuntimeMenu()
                      indexMap = flattenAll(menu.items)
                      systray.sendAction({
                          type: 'update-menu',
                          menu: {...systray.menu, items: toSysTrayItems(menu.items)}
                      })
                  }
              }, 500)
          }
          // Immediate UI refresh
          menu = await buildRuntimeMenu()
          indexMap = flattenAll(menu.items)
          systray.sendAction({type: 'update-menu', menu: {...systray.menu, items: toSysTrayItems(menu.items)}})
          return
      }

      if (selected?.action === 'restartServer') {
          trayLogs.append('tray', 'Restarting Junie Explorer…')
          const stopExternal = async () => {
              try {
                  const headers: any = {}
                  if (process.env.JUNIE_ADMIN_TOKEN) headers['X-Admin-Token'] = process.env.JUNIE_ADMIN_TOKEN
                  await fetch(`${baseUrl}/api/admin/shutdown`, {method: 'POST', headers})
              } catch {
              }
              return new Promise<void>((resolve) => {
                  const pollDown = setInterval(async () => {
                      if (!(await isServerRunning(baseUrl))) {
                          clearInterval(pollDown);
                          resolve()
                      }
                  }, 500)
              })
          }

          if (serverProcess) {
              try {
                  serverProcess.kill('SIGTERM')
              } catch {
              }
              serverProcess = undefined
              serverUp = false
          } else if (await isServerRunning(baseUrl)) {
              await stopExternal()
          }

          const {child} = await launchServerAndCapture(trayLogs)
          serverProcess = child
          openInBrowser(debugServer.url)
          if (!spinnerInterval) {
              let on = false
              spinnerInterval = setInterval(() => {
                  on = !on;
                  setIcon(on ? '' : icon)
              }, 300)
          }
          const poll2 = setInterval(async () => {
              serverUp = await isServerRunning(baseUrl)
              if (serverUp) {
                  clearInterval(poll2)
                  if (spinnerInterval) {
                      clearInterval(spinnerInterval);
                      spinnerInterval = undefined;
                      setIcon(icon)
                  }
                  menu = await buildRuntimeMenu()
                  indexMap = flattenAll(menu.items)
                  systray.sendAction({
                      type: 'update-menu',
                      menu: {...systray.menu, items: toSysTrayItems(menu.items), icon}
                  })
              }
          }, 1000)
          return
      }

      if (!selected) return

      if (selected.action === 'quit') {
          systray.kill(false)
          process.exit(0)
          return
      }

      await handleAction(selected, {baseUrl, debugUrl: debugServer.url, opener: openInBrowser})

      // After reloads, rebuild menus to reflect any changes
      menu = await buildRuntimeMenu()
      indexMap = flattenAll(menu.items)
      systray.sendAction({type: 'update-menu', menu: {...systray.menu, items: toSysTrayItems(menu.items)}})
  })
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
