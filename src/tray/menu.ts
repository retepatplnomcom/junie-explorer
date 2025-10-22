export interface MenuItem {
  title: string
  action?:
    | 'open'
    | 'openDebug'
    | 'reloadAll'
    | 'reloadProject'
    | 'reloadIssue'
    | 'quit'
    | 'startServer'
    | 'stopServer'
    | 'restartServer'
    | 'confirmStart'
    | 'confirmStop'
    | 'confirmRestart'
    | 'cancelConfirm'
    | 'noop'
  items?: MenuItem[]
  project?: string
  issue?: string
  enabled?: boolean
}

export interface Menu {
  items: MenuItem[]
}

type Fetcher = (input: any, init?: any) => Promise<Response>

export async function buildMenu(options: { baseUrl: string, fetcher?: Fetcher, maxIssuesPerProject?: number }): Promise<Menu> {
  const { baseUrl, fetcher = fetch, maxIssuesPerProject = 25 } = options

  const projectsRes = await fetcher(`${baseUrl}/api/admin/projects`)
  const projects: Array<{ name: string }> = projectsRes.ok ? await projectsRes.json() : []

  const reloadProjectItems: MenuItem[] = []
  const reloadIssueItems: MenuItem[] = []

  for (const p of projects) {
    reloadProjectItems.push({ title: p.name, action: 'reloadProject', project: p.name })

    // Issues submenu per project
    const issuesRes = await fetcher(`${baseUrl}/api/admin/projects/${encodeURIComponent(p.name)}/issues`)
    const issues: Array<{ id: string, name: string }> = issuesRes.ok ? await issuesRes.json() : []
    const limited = issues.slice(0, maxIssuesPerProject)

    const issueItems: MenuItem[] = limited.map((iss) => ({
      title: iss.name,
      action: 'reloadIssue',
      project: p.name,
      issue: iss.id,
    }))

    reloadIssueItems.push({ title: p.name, items: issueItems })
  }

  const menu: Menu = {
    items: [
      { title: 'Open Junie Explorer…', action: 'open' },
      { title: 'Open Debug Log…', action: 'openDebug' },
      { title: 'Reload All Logs', action: 'reloadAll' },
      { title: 'Reload Project', items: reloadProjectItems },
      { title: 'Reload Issue', items: reloadIssueItems },
      { title: 'Quit', action: 'quit' },
    ]
  }

  return menu
}

export async function handleAction(item: Partial<MenuItem> & { action?: MenuItem['action'] }, ctx: { baseUrl: string, debugUrl?: string, fetcher?: Fetcher, opener?: (url: string) => void }) {
  const { baseUrl, fetcher = fetch, opener = (url: string) => { /* istanbul ignore next */ if (typeof window !== 'undefined') window.open(url, '_blank') } } = ctx

  switch (item.action) {
    case 'open': {
      opener(`${baseUrl}/`)
      break
    }
    case 'reloadAll': {
      await fetcher(`${baseUrl}/api/admin/reload/all`, { method: 'POST' })
      break
    }
    case 'openDebug': {
      const target = ctx.debugUrl || `${baseUrl}/debug`
      opener(target)
      break
    }
    case 'reloadProject': {
      if (!item.project) return
      await fetcher(`${baseUrl}/api/admin/reload/project/${encodeURIComponent(item.project)}`, { method: 'POST' })
      break
    }
    case 'reloadIssue': {
      if (!item.project || !item.issue) return
      await fetcher(`${baseUrl}/api/admin/reload/issue/${encodeURIComponent(item.project)}/${encodeURIComponent(item.issue)}`, { method: 'POST' })
      break
    }
    case 'quit': {
      // handled by runtime tray entrypoint
      break
    }
    default:
      break
  }
}
