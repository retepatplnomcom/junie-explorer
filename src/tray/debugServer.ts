import http from 'node:http'
import path from 'node:path'
import { TrayLogBuffer } from './trayLogs.js'

export interface DebugServer {
  url: string
  port: number
  close: () => void
}

export function startTrayDebugServer(logs: TrayLogBuffer): Promise<DebugServer> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://localhost')

      if (u.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Junie Explorer — Tray Debug Log</title>
  <style>
    body { font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Noto Sans, Helvetica Neue, Arial; margin: 0; padding: 12px; }
    .toolbar { display:flex; gap:.5rem; align-items:center; margin-bottom:.5rem; }
    #log { white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; height: 75vh; overflow: auto; border: 1px solid #4443; padding: .75rem; border-radius:.5rem; background:#000; color:#0f0 }
    .muted { color:#666 }
    button { padding: 6px 10px; }
  </style>
</head>
<body>
  <div class="toolbar">
    <h1 style="font-size: 1.1rem; margin: 0;">Tray Debug Log</h1>
    <div class="muted" id="status">connecting…</div>
    <button id="clear">Clear</button>
    <button id="pause">Pause</button>
    <button id="resume" disabled>Resume</button>
  </div>
  <div id="log"></div>
  <script>
    (function(){
      const $log = document.getElementById('log')
      const $status = document.getElementById('status')
      const $clear = document.getElementById('clear')
      const $pause = document.getElementById('pause')
      const $resume = document.getElementById('resume')
      let paused = false

      function add(line){
        if (paused) return
        const div = document.createElement('div')
        div.textContent = line
        $log.appendChild(div)
        $log.scrollTop = $log.scrollHeight
      }

      $clear.onclick = () => { $log.innerHTML = '' }
      $pause.onclick = () => { paused = true; $pause.disabled = true; $resume.disabled = false }
      $resume.onclick = () => { paused = false; $pause.disabled = false; $resume.disabled = true }

      // Initial backlog
      fetch('/logs?limit=200').then(r => r.json()).then(d => (d.lines||[]).forEach(add)).catch(()=>{})

      function connect(){
        const es = new EventSource('/stream')
        es.onopen = () => { $status.textContent = 'live' }
        es.onerror = () => { $status.textContent = 'reconnecting…'; try { es.close() } catch(e){}; setTimeout(connect, 2000) }
        es.onmessage = (ev) => add(ev.data)
      }
      connect()
    })()
  </script>
</body>
</html>`) ;
        return
      }

      if (u.pathname === '/logs') {
        const limit = Number(u.searchParams.get('limit') ?? '200')
        const lines = logs.lines(isNaN(limit) ? 200 : limit)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ lines }))
        return
      }

      if (u.pathname === '/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        })
        const send = (line: string) => { res.write(`data: ${line.replace(/\n/g, ' ')}\n\n`) }
        const unsub = logs.subscribe(send)
        const hb = setInterval(() => { try { res.write(': ping\n\n') } catch {} }, 30000)
        req.on('close', () => { clearInterval(hb); unsub(); res.end() })
        return
      }

      res.statusCode = 404
      res.end('Not found')
    })

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (addr && typeof addr !== 'string') {
        const url = `http://127.0.0.1:${addr.port}/`
        resolve({ url, port: addr.port, close: () => server.close() })
      } else {
        reject(new Error('Failed to start tray debug server'))
      }
    })
  })
}
