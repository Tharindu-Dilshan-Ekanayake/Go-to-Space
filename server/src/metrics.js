import { monitorEventLoopDelay } from 'node:perf_hooks'

/**
 * How hard this pod is working, read from /api/health: CPU (a share of one core since the
 * last reading), the event loop's delay - the number that tells you a pod is full: when
 * it climbs past ~50 ms every player on the pod feels lag - memory and what's running.
 * Cheap enough to read as often as you like.
 */
const loop = monitorEventLoopDelay({ resolution: 10 })
loop.enable()

let lastCpu = process.cpuUsage()
let lastAt = process.hrtime.bigint()

/** `extra` is merged in (players, rooms). */
export function readMetrics(extra = {}) {
  const cpu = process.cpuUsage()
  const now = process.hrtime.bigint()
  const wallMicros = Number(now - lastAt) / 1000
  const usedMicros = cpu.user - lastCpu.user + (cpu.system - lastCpu.system)
  const cpuPct = wallMicros > 0 ? (100 * usedMicros) / wallMicros : 0
  lastCpu = cpu
  lastAt = now
  const out = {
    ...extra,
    cpuPct: Math.round(cpuPct * 10) / 10,
    loopLagMs: { mean: Math.round(loop.mean / 1e4) / 100, p99: Math.round(loop.percentile(99) / 1e4) / 100, max: Math.round(loop.max / 1e4) / 100 },
    rssMb: Math.round(process.memoryUsage().rss / 1048576),
    uptimeS: Math.round(process.uptime()),
  }
  loop.reset()
  return out
}
