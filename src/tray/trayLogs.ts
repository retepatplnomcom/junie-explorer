export class TrayLogBuffer {
  private buffer: string[] = []
  private max = 1000
  private listeners: Set<(line: string) => void> = new Set()

  constructor(max = 1000) { this.max = max }

  append(source: 'tray' | 'server:out' | 'server:err', line: string) {
    const ts = new Date().toISOString()
    const cleaned = line.replace(/\r?\n$/, '')
    const framed = `[${ts}] [${source}] ${cleaned}`
    this.buffer.push(framed)
    if (this.buffer.length > this.max) this.buffer.shift()
    for (const l of this.listeners) l(framed)
  }

  lines(limit = 200) {
    return this.buffer.slice(-Math.max(0, limit))
  }

  subscribe(cb: (line: string) => void) {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
}
