import { roomStore } from '../../server/netlify-store.mjs'

export default async function expire() {
  await roomStore().sweep(Date.now())
  return new Response(null, { status: 204 })
}

export const config = { schedule: '*/15 * * * *' }
