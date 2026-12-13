import { handleRoom } from '../../server/rooms.mjs'
import { roomStore } from '../../server/netlify-store.mjs'

export default async function room(request) {
  try {
    return await handleRoom(request, roomStore(), process.env)
  } catch {
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}

export const config = {
  path: '/api/room',
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 160 }
}
