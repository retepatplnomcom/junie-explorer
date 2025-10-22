/** @jsxImportSource @kitajs/html */
import express from 'express'
import { AppRequest, AppResponse } from '../types.js'

const router = express.Router({ mergeParams: true })

router.get('/debug', async (req: AppRequest, res: AppResponse) => {
  const body = (
    <html>
      <head>
        <title>Junie Explorer — Debug Log</title>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="stylesheet" href="/css/app.css" />
        <style>{`
          body { padding: 1rem; }
          #log { white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; }
          .toolbar { display:flex; gap:.5rem; align-items:center; margin-bottom:.5rem; }
          .logbox { height: 70vh; overflow:auto; border: 1px solid #4443; padding: .75rem; border-radius:.5rem; background:#000; color:#0f0; }
          .muted { color:#888 }
        `}</style>
      </head>
      <body>
        <div class="toolbar">
          <h1 class="text-xl font-bold">Debug Log</h1>
          <div class="muted" id="status">connecting…</div>
          <button class="btn btn-sm" id="clear">Clear</button>
          <button class="btn btn-sm" id="pause">Pause</button>
          <button class="btn btn-sm" id="resume" disabled>Resume</button>
        </div>
        <div id="log" class="logbox"></div>
        <script>{`
          (async function(){
            const $log = document.getElementById('log')
            const $status = document.getElementById('status')
            const $clear = document.getElementById('clear')
            const $pause = document.getElementById('pause')
            const $resume = document.getElementById('resume')
            let paused = false

            function add(line){
              if (paused) return
              const span = document.createElement('div')
              span.textContent = line
              $log.appendChild(span)
              $log.scrollTop = $log.scrollHeight
            }

            $clear.onclick = () => { $log.innerHTML = '' }
            $pause.onclick = () => { paused = true; $pause.disabled = true; $resume.disabled = false }
            $resume.onclick = () => { paused = false; $pause.disabled = false; $resume.disabled = true }

            try {
              // Initial backlog
              const res = await fetch('/api/admin/logs?limit=200')
              if (res.ok) {
                const data = await res.json()
                for (const line of (data.lines || [])) add(line)
              }
            } catch {}

            try {
              function connect(){
                const es = new EventSource('/api/admin/logs/stream')
                es.onopen = () => { $status.textContent = 'live' }
                es.onerror = () => {
                  $status.textContent = 'reconnecting…'
                  try { es.close() } catch {}
                  setTimeout(connect, 2000)
                }
                es.onmessage = (ev) => add(ev.data)
              }
              connect()
            } catch (e) {
              $status.textContent = 'error'
            }
          })()
        `}</script>
      </body>
    </html>
  )

  res.send('<!doctype html>' + String(body))
})

export default router
