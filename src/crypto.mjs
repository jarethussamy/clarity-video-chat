const utf8 = new TextEncoder()
const read = new TextDecoder('utf-8', { fatal: true })

export function encode(bytes) {
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export function decode(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw Error('Bad encoding')
  const raw = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
  if (encode(bytes) !== text) throw Error('Bad encoding')
  return bytes
}

export const random = n => crypto.getRandomValues(new Uint8Array(n))
export const token = (n = 32) => encode(random(n))
export const digest = async text => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text))))

export async function inviteKey(secret) {
  return crypto.subtle.importKey('raw', decode(secret), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

// Additional data binds every packet to a protocol version, room and round.
export async function seal(key, context, message) {
  const iv = random(12)
  const algorithm = { name: 'AES-GCM', iv, additionalData: utf8.encode('Clarity/v2/' + context) }
  const body = await crypto.subtle.encrypt(algorithm, key, utf8.encode(JSON.stringify(message)))
  const packet = new Uint8Array(12 + body.byteLength)
  packet.set(iv)
  packet.set(new Uint8Array(body), 12)
  return encode(packet)
}

export async function openPacket(key, context, packet) {
  const bytes = decode(packet)
  const algorithm = { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: utf8.encode('Clarity/v2/' + context) }
  return JSON.parse(read.decode(await crypto.subtle.decrypt(algorithm, key, bytes.subarray(12))))
}

export function parseInvite(input, base) {
  if (input.length > 60000) throw Error('That link is too long.')
  let url
  try { url = new URL(input.trim()) } catch { throw Error('Paste the full call link, including the part after #.') }
  if (url.username || url.password || url.search) throw Error('Check that you copied a Clarity call link.')
  if (url.origin === 'https://meet.jit.si' && /^\/clarity-[\w-]{4,160}\/?$/i.test(url.pathname) && !url.hash) {
    return { group: url.href }
  }
  const match = /^#call=([\w-]{22})\.([\w-]{43})$/.exec(url.hash)
  if (!match || url.origin !== base.origin || url.pathname !== base.pathname ||
      !['https:', 'http:'].includes(url.protocol)) throw Error('Use a full Clarity link from this site, including the part after #.')
  try { decode(match[1]); decode(match[2]) } catch { throw Error('This invitation is incomplete. Copy the whole link again.') }
  return { id: match[1], secret: match[2] }
}

// Show the same fingerprint summary at both ends. Compare over a trusted channel.
export async function safetyCode(pc) {
  const fingerprints = [pc.localDescription, pc.remoteDescription].map(desc => {
    const list = [...desc.sdp.matchAll(/^a=fingerprint:sha-256 ([0-9A-F:]+)\r?$/gim)]
    if (!list.length) throw Error('No supported fingerprint')
    return [...new Set(list.map(m => m[1].toUpperCase()))].sort().join(',')
  })
  const bytes = decode(await digest('Clarity fingerprints v1/' + fingerprints.sort().join('/')))
  return Array.from(bytes.slice(0, 6), x => x.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g).join(' ')
}

async function backupKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function lockBackup(contacts, password) {
  if (password.length < 12) throw Error('Use at least 12 characters.')
  const salt = random(16)
  const key = await backupKey(password, salt)
  return { format: 'clarity-backup-v2', salt: encode(salt), packet: await seal(key, 'contacts', contacts) }
}

export async function unlockBackup(file, password) {
  if (file?.format !== 'clarity-backup-v2' || file.salt?.length !== 22) throw Error('Choose a Clarity backup.')
  try {
    return await openPacket(await backupKey(password, decode(file.salt)), 'contacts', file.packet)
  } catch { throw Error('Check your password and backup file.') }
}
