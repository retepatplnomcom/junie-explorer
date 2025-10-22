import express from 'express'
import { AppRequest, AppResponse } from '../types.js'
import { Project } from '../../Project.js'
import { Issue } from '../../Issue.js'
import { logBuffer, sse } from '../logs.js'

const router = express.Router({ mergeParams: true })

function isLocalRequest(req: AppRequest) {
  const addr = (req.socket?.remoteAddress || req.ip || '') as string
  const host = (req.headers['host'] || '') as string
  const isLoopback =
    addr === '127.0.0.1' ||
    addr === '::1' ||
    addr?.startsWith('::ffff:127.0.0.1')
  const isHostLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1')
  return isLoopback || isHostLocal
}

router.use((req: AppRequest, res: AppResponse, next) => {
  // Localhost guard
  if (!isLocalRequest(req)) {
    return res.status(403).json({ error: 'Forbidden' })
  }

  // Optional token check
  const requiredToken = process.env.JUNIE_ADMIN_TOKEN
  if (requiredToken) {
    const provided = (req.headers['x-admin-token'] || req.query.token) as string | undefined
    if (provided !== requiredToken) {
      return res.status(401).json({ error: 'Unauthorized' })
    }
  }

  next()
})

// List projects for menu population
router.get('/api/admin/projects', async (req: AppRequest, res: AppResponse) => {
  try {
    const projects = Array.from((await req.jetBrains?.projects ?? new Map<string, Project>()).values())
    res.json(projects.map(p => ({ name: p.name })))
  } catch (e) {
    console.error('admin: projects error', e)
    res.status(500).json({ error: 'Internal Server Error' })
  }
})

// List issues for a project
router.get('/api/admin/projects/:projectId/issues', async (req: AppRequest, res: AppResponse) => {
  try {
    const { projectId } = req.params as { projectId: string }
    const project = await req.jetBrains?.getProjectByName(projectId)
    if (!project) return res.status(404).json({ error: 'Project not found' })
    const issues = Array.from((await project.issues).values())
    res.json(issues.map(issue => ({ id: issue.id, name: issue.name })))
  } catch (e) {
    console.error('admin: issues error', e)
    res.status(500).json({ error: 'Internal Server Error' })
  }
})

// Logs endpoints
router.get('/api/admin/logs', async (req: AppRequest, res: AppResponse) => {
  try {
    const limit = Number(req.query.limit ?? 200)
    res.json({ lines: logBuffer.lines(isNaN(limit) ? 200 : limit) })
  } catch (e) {
    console.error('admin: logs error', e)
    res.status(500).json({ error: 'Internal Server Error' })
  }
})

router.get('/api/admin/logs/stream', async (req: AppRequest, res: AppResponse) => {
  try {
    sse(res)
  } catch (e) {
    console.error('admin: logs stream error', e)
    res.status(500).end()
  }
})

// Graceful shutdown (localhost only)
router.post('/api/admin/shutdown', async (req: AppRequest, res: AppResponse) => {
  try {
    // Respond first, then exit shortly after so the response can flush
    res.json({ ok: true })
    setTimeout(() => {
      try { console.log('Admin: shutdown requested, exiting process') } catch {}
      process.exit(0)
    }, 150)
  } catch (e) {
    console.error('admin: shutdown error', e)
    res.status(500).json({ error: 'Internal Server Error' })
  }
})

// Reload all
router.post('/api/admin/reload/all', async (req: AppRequest, res: AppResponse) => {
  try {
    logBuffer.append('info', 'Reload all requested')
    await req.jetBrains?.reload()
    await req.jetBrains?.metrics
    logBuffer.append('info', 'Reload all completed')
    res.json({ ok: true })
  } catch (e) {
    console.error('admin: reload all error', e)
    logBuffer.append('error', `Reload all error: ${String(e)}`)
    res.status(500).json({ error: 'Internal Server Error' })
  }
})

// Reload project
router.post('/api/admin/reload/project/:projectId', async (req: AppRequest, res: AppResponse) => {
  try {
    const { projectId } = req.params as { projectId: string }
    logBuffer.append('info', `Reload project requested: ${projectId}`)
    const project = await req.jetBrains?.getProjectByName(projectId)
    if (!project) return res.status(404).json({ error: 'Project not found' })
    project.reload()
    await req.jetBrains?.metrics
    logBuffer.append('info', `Reload project completed: ${projectId}`)
    res.json({ ok: true })
  } catch (e) {
    console.error('admin: reload project error', e)
    logBuffer.append('error', `Reload project error: ${String(e)}`)
    res.status(500).json({ error: 'Internal Server Error' })
  }
})

// Reload issue
router.post('/api/admin/reload/issue/:projectId/:issueId', async (req: AppRequest, res: AppResponse) => {
  try {
    const { projectId, issueId } = req.params as { projectId: string, issueId: string }
    logBuffer.append('info', `Reload issue requested: ${projectId}/${issueId}`)
    const project = await req.jetBrains?.getProjectByName(projectId)
    if (!project) return res.status(404).json({ error: 'Project not found' })
    const issue = await project.getIssueById(issueId)
    if (!issue) return res.status(404).json({ error: 'Issue not found' })
    issue.reload()
    await req.jetBrains?.metrics
    logBuffer.append('info', `Reload issue completed: ${projectId}/${issueId}`)
    res.json({ ok: true })
  } catch (e) {
    console.error('admin: reload issue error', e)
    logBuffer.append('error', `Reload issue error: ${String(e)}`)
    res.status(500).json({ error: 'Internal Server Error' })
  }
})

export default router
