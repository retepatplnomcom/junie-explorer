import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { buildMenu, handleAction, MenuItem } from './menu.js'
import { startSysTrayWithRecovery } from './startup.js'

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

async function launchServer(): Promise<void> {
  console.log('Launching Junie Explorer server (bun run dev) ...')
  const child = spawn('bun', ['run', 'dev'], { stdio: 'ignore', detached: true })
  child.unref()
}

function toSysTrayItems(items: MenuItem[]): any[] {
  return items.map(i => ({
    title: i.title,
    tooltip: i.title,
    checked: false,
    enabled: true,
    // @ts-ignore nested items for systray
    items: i.items ? toSysTrayItems(i.items) : undefined,
  }))
}

function flattenActions(items: MenuItem[], acc: Array<Partial<MenuItem>> = []): Array<Partial<MenuItem>> {
  for (const i of items) {
    if (i.action) acc.push(i)
    if (i.items) flattenActions(i.items, acc)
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

  let serverUp = await isServerRunning(baseUrl)

  const buildRuntimeMenu = async () => {
    if (!serverUp) {
      // Minimal menu to start server or quit
      const items: MenuItem[] = [
        { title: 'Start Server', action: 'open' },
        { title: 'Quit', action: 'quit' },
      ]
      return { items }
    }
    return await buildMenu({ baseUrl })
  }

  let menu = await buildRuntimeMenu()
  let actions = flattenActions(menu.items)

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

  systray.onClick(async (action: any) => {
    // Heuristic: systray2 provides seq_id that maps to click order across flattened items
    // We map the click to our flattened actions array
    const idx = action?.seq_id ?? -1
    const selected = actions[idx]

    if (!serverUp && selected?.title === 'Start Server') {
      await launchServer()
      // give server a moment to start
      setTimeout(async () => {
        serverUp = await isServerRunning(baseUrl)
        menu = await buildRuntimeMenu()
        actions = flattenActions(menu.items)
        systray.sendAction({ type: 'update-menu', menu: { ...systray.menu, items: toSysTrayItems(menu.items) } })
      }, 2000)
      return
    }

    if (!selected) return

    if (selected.action === 'quit') {
      systray.kill(false)
      process.exit(0)
      return
    }

    await handleAction(selected, { baseUrl, opener: openInBrowser })

    // After reloads, rebuild menus to reflect any changes
    menu = await buildRuntimeMenu()
    actions = flattenActions(menu.items)
    systray.sendAction({ type: 'update-menu', menu: { ...systray.menu, items: toSysTrayItems(menu.items) } })
  })
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
