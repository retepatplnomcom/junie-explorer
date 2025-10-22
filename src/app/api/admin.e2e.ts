import { test, expect } from '@playwright/test'

// These tests use the Playwright webServer configured in playwright.config.ts
// which starts the Junie Explorer app on localhost:3000 with fixtures.

test.describe('Admin API', () => {
  const baseURL = 'http://localhost:3000'

  test('should list projects for menu population', async ({ request }) => {
    const res = await request.get(`${baseURL}/api/admin/projects`)
    if (!res.ok()) {
      console.error('GET /api/admin/projects failed', res.status(), await res.text())
    }
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(Array.isArray(body)).toBeTruthy()
    if (body.length > 0) {
      expect(body[0]).toHaveProperty('name')
      expect(typeof body[0].name).toBe('string')
    }
  })

  test('should list issues for a given project', async ({ request }) => {
    const resProjects = await request.get(`${baseURL}/api/admin/projects`)
    expect(resProjects.ok()).toBeTruthy()
    const projects: Array<{ name: string }> = await resProjects.json()

    test.skip(projects.length === 0, 'No projects available in fixtures')

    const projectId = projects[0].name
    const resIssues = await request.get(`${baseURL}/api/admin/projects/${encodeURIComponent(projectId)}/issues`)
    expect(resIssues.ok()).toBeTruthy()
    const issues: Array<{ id: string, name: string }> = await resIssues.json()
    expect(Array.isArray(issues)).toBeTruthy()
    if (issues.length > 0) {
      expect(issues[0]).toHaveProperty('id')
      expect(issues[0]).toHaveProperty('name')
    }
  })

  test('should reload all, project and issue', async ({ request }) => {
    // Reload all
    const resAll = await request.post(`${baseURL}/api/admin/reload/all`)
    expect(resAll.ok()).toBeTruthy()
    const allBody = await resAll.json()
    expect(allBody).toEqual({ ok: true })

    // Find a project
    const resProjects = await request.get(`${baseURL}/api/admin/projects`)
    expect(resProjects.ok()).toBeTruthy()
    const projects: Array<{ name: string }> = await resProjects.json()

    test.skip(projects.length === 0, 'No projects available in fixtures')

    const projectId = projects[0].name

    // Reload project
    const resProject = await request.post(`${baseURL}/api/admin/reload/project/${encodeURIComponent(projectId)}`)
    expect(resProject.ok()).toBeTruthy()
    const projectBody = await resProject.json()
    expect(projectBody).toEqual({ ok: true })

    // Find an issue
    const resIssues = await request.get(`${baseURL}/api/admin/projects/${encodeURIComponent(projectId)}/issues`)
    expect(resIssues.ok()).toBeTruthy()
    const issues: Array<{ id: string, name: string }> = await resIssues.json()

    test.skip(issues.length === 0, 'No issues available in fixtures')

    const issueId = issues[0].id

    const resIssue = await request.post(`${baseURL}/api/admin/reload/issue/${encodeURIComponent(projectId)}/${encodeURIComponent(issueId)}`)
    expect(resIssue.ok()).toBeTruthy()
    const issueBody = await resIssue.json()
    expect(issueBody).toEqual({ ok: true })
  })

  test('should provide logs and SSE stream endpoint', async ({ request }) => {
    const res = await request.get(`${baseURL}/api/admin/logs?limit=5`)
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(body).toHaveProperty('lines')
    expect(Array.isArray(body.lines)).toBeTruthy()
  })
})
