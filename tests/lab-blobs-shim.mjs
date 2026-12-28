// Lab-only in-memory stand-in for @netlify/blobs, implementing exactly
// the subset the shipped Netlify functions use (get, getWithMetadata,
// set with onlyIfMatch / onlyIfNew, delete). It exists so the two-peer
// lab can run the REAL netlify/functions/signaling.js handler locally —
// the logic under test is the shipped code, not a reimplementation.
// Never imported by the app or by production code paths.

const stores = new Map();

function storeFor(name) {
  if (!stores.has(name)) stores.set(name, { rows: new Map(), counter: 0 });
  return stores.get(name);
}

export function getStore({ name } = {}) {
  const s = storeFor(name || "default");
  return {
    async get(key) {
      const row = s.rows.get(key);
      return row ? row.data : null;
    },
    async getWithMetadata(key) {
      const row = s.rows.get(key);
      if (!row) return null;
      return { data: row.data, etag: row.etag, metadata: row.metadata || {} };
    },
    async set(key, value, opts = {}) {
      const row = s.rows.get(key);
      if (opts.onlyIfMatch && (!row || row.etag !== opts.onlyIfMatch)) {
        throw new Error("Blob precondition failed (onlyIfMatch)");
      }
      if (opts.onlyIfNew && row) {
        throw new Error("Blob precondition failed (onlyIfNew)");
      }
      const etag = String(++s.counter);
      s.rows.set(key, {
        data: String(value),
        etag,
        metadata: opts.metadata || {},
      });
      return { modified: true, etag };
    },
    async setJSON(key, value, opts = {}) {
      return this.set(key, JSON.stringify(value), opts);
    },
    async delete(key) {
      s.rows.delete(key);
    },
  };
}
