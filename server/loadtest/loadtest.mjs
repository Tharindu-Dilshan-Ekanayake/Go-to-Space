// Load test: starts this game server and fills it with bots that walk about like players,
// then reports how it copes - the server's own CPU, event-loop lag and memory (read from
// /api/health) and the traffic each player costs.
//
//   npm run loadtest -- <bots> [seconds]        e.g.  npm run loadtest -- 320 30
//
// Reading it: serverCpuPct is a share of ONE core on this machine. loopLagP99Ms is the number
// that matters for feel: while it stays under ~50 ms nobody on the server notices lag. A
// Legion pod is 1 vCPU, usually slower than a dev machine: leave a wide margin (the pod's
// seatCap in .github/workflows/deploy.yml is chosen for that).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@colyseus/sdk'

const BOTS = Number(process.argv[2] || 16)
const SECONDS = Number(process.argv[3] || 30)
const PORT = Number(process.argv[4] || 2640)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'load-'))

const server = spawn(process.execPath, ['src/server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(tmp, 'g.db'), NODE_ENV: 'production', CLIENT_ORIGIN: 'http://localhost' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const health = async () => (await fetch(`http://localhost:${PORT}/api/health`)).json()
for (let i = 0; i < 50; i += 1) {
  try {
    await health()
    break
  } catch {
    await wait(200)
  }
}

let joined = 0
let failed = 0
const rooms = new Set()
const bots = []
let bytes = 0
let patches = 0

function startBot(i) {
  return (async () => {
    const client = new Client(`ws://localhost:${PORT}`)
    try {
      const room = await client.joinOrCreate('game', { name: `Bot${i}`, gameSlug: 'go-to-space' })
      joined += 1
      for (const t of ['profile', 'saveTicket', 'spawn', 'clock', 'leaderboards', 'correct', 'delivered', 'picked', 'trip', 'arrive', 'denied', 'badge', 'reward', 'oxygen', 'guide']) room.onMessage(t, () => {})
      rooms.add(room.roomId)
      const ws = room.connection?.transport?.ws
      if (ws?.addEventListener) {
        ws.addEventListener('message', (ev) => {
          bytes += ev.data?.byteLength ?? ev.data?.length ?? 0
          patches += 1
        })
      }
      // A walk like a player's: ~10 Hz, ~8 m/s, turning now and then, staying on the plaza.
      let x = (Math.random() - 0.5) * 40
      let z = 20 + Math.random() * 10
      let yaw = Math.random() * Math.PI * 2
      const id = setInterval(() => {
        if (Math.random() < 0.08) yaw += (Math.random() - 0.5) * 2
        x += Math.sin(yaw) * 0.4
        z += Math.cos(yaw) * 0.4
        if (Math.abs(x) > 40) yaw = Math.PI - yaw
        if (z < 14 || z > 44) yaw = -yaw
        x = Math.max(-45, Math.min(45, x))
        z = Math.max(8, Math.min(48, z))
        room.send('pos', { x, y: 0, z, r: yaw, a: 'walk', t: Math.round(performance.now()) })
      }, 50)
      bots.push({ room, id })
    } catch (err) {
      failed += 1
      if (failed < 4) console.log('join failed:', String(err?.message || err).slice(0, 120))
    }
  })()
}

// Join in small waves, as players arrive.
const t0 = Date.now()
for (let i = 0; i < BOTS; i += 1) {
  startBot(i)
  if (i % 8 === 7) await wait(150)
}
while (joined + failed < BOTS && Date.now() - t0 < 60000) await wait(200)
const joinMs = Date.now() - t0
console.log(`joined ${joined}/${BOTS} in ${(joinMs / 1000).toFixed(1)} s (${failed} failed) across ${rooms.size} rooms`)

await wait(2000)
await health() // reset the CPU window
bytes = 0
patches = 0
const samples = []
for (let s = 0; s < SECONDS; s += 5) {
  await wait(5000)
  const h = await health()
  samples.push(h)
}
const avg = (k) => samples.reduce((a, h) => a + h[k], 0) / samples.length
const worst = (fn) => Math.max(...samples.map(fn))
console.log(
  JSON.stringify(
    {
      bots: joined,
      rooms: rooms.size,
      players: samples.at(-1).players,
      serverCpuPct: +avg('cpuPct').toFixed(1),
      serverCpuPeakPct: +worst((h) => h.cpuPct).toFixed(1),
      loopLagP99Ms: worst((h) => h.loopLagMs.p99),
      loopLagMaxMs: worst((h) => h.loopLagMs.max),
      rssMb: samples.at(-1).rssMb,
      kbPerSecPerBot: +(bytes / 1024 / SECONDS / Math.max(1, joined)).toFixed(2),
      messagesPerSecPerBot: +(patches / SECONDS / Math.max(1, joined)).toFixed(1),
    },
    null,
    1,
  ),
)

for (const b of bots) {
  clearInterval(b.id)
  try {
    b.room.leave(true)
  } catch {}
}
await wait(500)
server.kill()
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
const errs = serverLog.split('\n').filter((l) => /error|Error|ECONN/.test(l) && !/ExperimentalWarning/.test(l)).slice(0, 4)
if (errs.length) console.log('server errors:', errs.join(' | '))
process.exit(0)
