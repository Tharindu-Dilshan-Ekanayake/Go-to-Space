import { topPlayers } from './db.js'
import { activePlayers, broadcastAll } from './registry.js'

const REFRESH_MS = 60_000
let cached = { deliveries: [], earned: [], places: [], playtime: [], updatedAt: 0 }

/** Latest top-10 boards (Most Deliveries, Most Money Earned, Most Places Visited, Top Playtime). */
export function getLeaderboards() {
  return cached
}

async function refresh() {
  try {
    // Fold in progress from people still playing here, so the boards aren't a save
    // behind. Other pods do the same for theirs. Only profiles that changed are written
    // (GameRoom.saveAll), so a quiet lobby costs the database nothing.
    const rooms = new Set([...activePlayers.values()].map(({ room }) => room))
    await Promise.all([...rooms].map((room) => room.saveAll(false)))
    cached = { ...(await topPlayers(10)), updatedAt: Date.now() }
    broadcastAll('leaderboards', cached)
  } catch (err) {
    console.error('[leaderboards] refresh failed', err)
  }
}

export function startLeaderboards() {
  refresh()
  const id = setInterval(refresh, REFRESH_MS)
  return () => clearInterval(id)
}
