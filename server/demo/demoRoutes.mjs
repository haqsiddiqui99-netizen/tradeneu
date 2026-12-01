import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..', '..')

/** Pre-rendered walkthrough. Narration is the male neural voice en-US-AndrewNeural. */
const DEMOS = {
  'create-session': 'create-a-session.mp4',
  'bar-replay': 'bar-replay.mp4',
}

function demoFile(name) {
  const base = DEMOS[name]
  if (!base) return null
  return (
    [path.join(ROOT, 'public', 'demo', base), path.join(ROOT, 'dist', 'demo', base)].find((file) =>
      fs.existsSync(file),
    ) || null
  )
}

export function mountDemoRoutes(app) {
  app.get('/api/demo/:name', (req, res) => {
    const file = demoFile(req.params.name)
    if (!file) {
      res.status(404).json({ ok: false, error: 'demo_missing' })
      return
    }
    res.setHeader('Content-Type', 'video/mp4')
    res.setHeader('X-Voice', 'en-US-AndrewNeural')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    res.sendFile(file)
  })
}
