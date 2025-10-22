import { Response } from 'express'

export type LogLevel = 'info' | 'error'

class LogBuffer {
  private buffer: string[] = []
  private readonly max = 1000
  private listeners: Set<(line: string) => void> = new Set()

  append(level: LogLevel, message: string) {
    const ts = new Date().toISOString()
    const line = `[${ts}] [${level.toUpperCase()}] ${message}`
    this.buffer.push(line)
    if (this.buffer.length > this.max) this.buffer.shift()
    for (const l of this.listeners) l(line)
  }

  lines(limit = 200) {
    if (limit <= 0) return []
    return this.buffer.slice(-limit)
  }

  subscribe(send: (line: string) => void) {
    this.listeners.add(send)
    return () => this.listeners.delete(send)
  }
}

export const logBuffer = new LogBuffer()

export function sse(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()

  const send = (line: string) => {
    res.write(`data: ${line.replace(/\n/g, ' ')}\n\n`)
  }

  const unsubscribe = logBuffer.subscribe(send)

  // Heartbeat to keep connections alive behind proxies
  const hb = setInterval(() => {
    try { res.write(': ping\n\n') } catch { /* ignore */ }
  }, 30000)

  res.on('close', () => {
    clearInterval(hb)
    unsubscribe()
    res.end()
  })
}
