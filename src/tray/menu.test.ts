import { test, expect } from '@playwright/test'
import { buildMenu, handleAction } from './menu.js'

const sampleProjects = [{ name: 'DemoProject' }]
const sampleIssues = [{ id: '00000000-0000-0000-0000-000000000000', name: 'Demo Issue' }]

function createMockFetch() {
  const calls: Array<{ method: string, url: string, body?: any }> = []
  const fetcher = async (url: any, init?: any) => {
    const method = init?.method || 'GET'
    calls.push({ method, url: String(url), body: init?.body })

    if (String(url).endsWith('/api/admin/projects')) {
      return new Response(JSON.stringify(sampleProjects), { status: 200 })
    }
    if (String(url).includes('/api/admin/projects/DemoProject/issues')) {
      return new Response(JSON.stringify(sampleIssues), { status: 200 })
    }
    if (String(url).includes('/api/admin/reload')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    return new Response('Not Found', { status: 404 })
  }
  return { fetcher, calls }
}

test.describe('Tray Menu', () => {
  const baseUrl = 'http://localhost:3000'

  test('buildMenu should create expected structure', async () => {
    const { fetcher } = createMockFetch()
    const menu = await buildMenu({ baseUrl, fetcher })

    // top-level items include: Open, Open Debug, Reload All, Reload Project, Reload Issue, Quit
    expect(menu.items.length).toBeGreaterThanOrEqual(6)
    expect(menu.items[0].title).toMatch(/open/i)
    expect(menu.items.find(i => /debug/i.test(i.title))).toBeTruthy()
    expect(menu.items.find(i => /reload all/i.test(i.title))).toBeTruthy()
    const reloadProject = menu.items.find(i => /reload project/i.test(i.title))
    const reloadIssue = menu.items.find(i => /reload issue/i.test(i.title))
    expect(reloadProject?.items?.[0].title).toBe('DemoProject')
    expect(reloadIssue?.items?.[0].title).toBe('DemoProject')
    expect(reloadIssue?.items?.[0].items?.[0].title).toBe('Demo Issue')
  })

  test('handleAction should post to endpoints and open browser', async () => {
    const { fetcher, calls } = createMockFetch()
    const opened: string[] = []
    const opener = (url: string) => { opened.push(url) }

    await handleAction({ action: 'open' }, { baseUrl, fetcher, opener })
    expect(opened[0]).toBe(`${baseUrl}/`)

    await handleAction({ action: 'reloadAll' }, { baseUrl, fetcher, opener })
    expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/api/admin/reload/all'))).toBeTruthy()

    await handleAction({ action: 'openDebug' }, { baseUrl, fetcher, opener, debugUrl: 'http://127.0.0.1:12345/' })
    expect(opened.some(u => u === 'http://127.0.0.1:12345/')).toBeTruthy()

    await handleAction({ action: 'reloadProject', project: 'DemoProject' }, { baseUrl, fetcher, opener })
    expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/api/admin/reload/project/DemoProject'))).toBeTruthy()

    await handleAction({ action: 'reloadIssue', project: 'DemoProject', issue: sampleIssues[0].id }, { baseUrl, fetcher, opener })
    expect(calls.some(c => c.method === 'POST' && c.url.endsWith(`/api/admin/reload/issue/DemoProject/${sampleIssues[0].id}`))).toBeTruthy()
  })
})
