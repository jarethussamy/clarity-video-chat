import { getStore } from '@netlify/blobs'

export function roomStore() {
  const store = getStore({ name: 'clarity-rooms-v2', consistency: 'strong' })
  const write = async (id, data, condition) => {
    const result = await store.setJSON(id, data, { ...condition, metadata: { until: data.until } })
    return result.modified
  }
  return {
    get: id => store.getWithMetadata(id, { type: 'json' }),
    create: (id, data) => write(id, data, { onlyIfNew: true }),
    replace: (id, etag, data) => write(id, data, { onlyIfMatch: etag }),
    remove: id => store.delete(id),
    async sweep(now) {
      for await (const page of store.list({ paginate: true })) {
        for (let i = 0; i < page.blobs.length; i += 20) {
          await Promise.all(page.blobs.slice(i, i + 20).map(async ({ key }) => {
            const record = await store.getMetadata(key)
            if (record?.metadata?.until <= now) await store.delete(key)
          }))
        }
      }
    }
  }
}
