// Browser phone-number handling for the modular app.
//
// The full validator is libphonenumber-js (max metadata), loaded LAZILY
// from the pinned CDN build — it is a devDependency for node/tests and is
// deliberately NOT bundled into the app. If the CDN load fails, a basic
// fallback applies and says so: saving is not blocked, but the result is
// flagged `limited` and the UI tells the user validation is limited.
// (Node/tests use src/phone/phone.mjs, which imports the package directly
// and returns the same result shape.)

export const PHONE_LIB_URL = 'https://cdn.jsdelivr.net/npm/libphonenumber-js@1.12.17/bundle/libphonenumber-max.js'
export const REGION_KEY = 'clarity-phone-region'

export const COUNTRIES = [
  ['US', 'United States', '1'], ['CA', 'Canada', '1'], ['GB', 'United Kingdom', '44'],
  ['IE', 'Ireland', '353'], ['FR', 'France', '33'], ['DE', 'Germany', '49'],
  ['ES', 'Spain', '34'], ['IT', 'Italy', '39'], ['NL', 'Netherlands', '31'],
  ['BE', 'Belgium', '32'], ['CH', 'Switzerland', '41'], ['AT', 'Austria', '43'],
  ['SE', 'Sweden', '46'], ['NO', 'Norway', '47'], ['DK', 'Denmark', '45'],
  ['FI', 'Finland', '358'], ['PL', 'Poland', '48'], ['PT', 'Portugal', '351'],
  ['GR', 'Greece', '30'], ['TR', 'Türkiye', '90'], ['UA', 'Ukraine', '380'],
  ['RU', 'Russia', '7'], ['IN', 'India', '91'], ['PK', 'Pakistan', '92'],
  ['BD', 'Bangladesh', '880'], ['CN', 'China', '86'], ['JP', 'Japan', '81'],
  ['KR', 'South Korea', '82'], ['AU', 'Australia', '61'], ['NZ', 'New Zealand', '64'],
  ['BR', 'Brazil', '55'], ['MX', 'Mexico', '52'], ['AR', 'Argentina', '54'],
  ['CL', 'Chile', '56'], ['CO', 'Colombia', '57'], ['PE', 'Peru', '51'],
  ['ZA', 'South Africa', '27'], ['NG', 'Nigeria', '234'], ['KE', 'Kenya', '254'],
  ['EG', 'Egypt', '20'], ['SA', 'Saudi Arabia', '966'], ['AE', 'UAE', '971'],
  ['IL', 'Israel', '972'], ['SG', 'Singapore', '65'], ['MY', 'Malaysia', '60'],
  ['ID', 'Indonesia', '62'], ['PH', 'Philippines', '63'], ['TH', 'Thailand', '66'],
  ['VN', 'Vietnam', '84']
].map(([code, name, calling]) => ({ code, name, calling }))

export function callingCodeOf(code) {
  return COUNTRIES.find(c => c.code === code)?.calling || ''
}
export function countryNameOf(code) {
  return COUNTRIES.find(c => c.code === code)?.name || code || ''
}

export function localeRegion() {
  try {
    const part = (navigator.language || '').split('-')[1]?.toUpperCase()
    if (part && COUNTRIES.some(c => c.code === part)) return part
  } catch { /* no navigator */ }
  return 'US'
}
export function rememberedRegion() {
  try { return localStorage.getItem(REGION_KEY) || localeRegion() } catch { return localeRegion() }
}
export function rememberRegion(code) {
  try { localStorage.setItem(REGION_KEY, code) } catch { /* private mode */ }
}

let lib = null
let libPromise = null
export function phoneLibState() { return lib ? 'ready' : libPromise ? 'loading' : 'idle' }
export function loadPhoneLib() {
  if (lib) return Promise.resolve(lib)
  if (libPromise) return libPromise
  libPromise = new Promise(resolve => {
    try {
      const script = document.createElement('script')
      script.src = PHONE_LIB_URL
      script.onload = () => { lib = globalThis.libphonenumber || null; resolve(lib) }
      script.onerror = () => resolve(null)
      document.head.appendChild(script)
    } catch { resolve(null) }
  })
  return libPromise
}

function splitExt(input) {
  const m = input.match(/(?:ext\.?|x|,|;)\s*(\d{1,6})\s*$/i)
  if (m && /\d/.test(input.slice(0, m.index))) return { main: input.slice(0, m.index).trim(), ext: m[1] }
  return { main: input, ext: null }
}

function withLib(L, raw, region) {
  const input = String(raw ?? '').trim()
  if (!input) return { ok: false, reason: 'Enter a phone number.' }
  const { main, ext } = splitExt(input)
  let parsed = null
  try { parsed = L.parsePhoneNumberFromString(main, region) } catch { parsed = null }
  if (!parsed) return { ok: false, reason: "That doesn't look like a phone number. Check the digits, or pick the right country." }
  if (!parsed.isValid()) {
    const digits = (parsed.nationalNumber || '').length
    const country = parsed.country || region
    return { ok: false, reason: country === 'US'
      ? `This looks like a US number with ${digits} digits — US numbers have 10 digits (plus the +1 country code).`
      : `This number doesn't match the pattern for ${country}. Check the digits or choose a different country.` }
  }
  return { ok: true, limited: false, e164: parsed.number, display: parsed.formatInternational(),
    country: parsed.country || region, ext: ext ?? parsed.ext ?? null }
}

function fallback(raw, region) {
  const input = String(raw ?? '').trim()
  if (!input) return { ok: false, limited: true, reason: 'Enter a phone number.' }
  const { main, ext } = splitExt(input)
  const digits = main.replace(/\D/g, '')
  if (main.trim().startsWith('+')) {
    if (digits.length >= 7 && digits.length <= 15) {
      return { ok: true, limited: true, e164: '+' + digits, display: input, country: '', ext }
    }
    return { ok: false, limited: true, reason: `That number has ${digits.length} digits — international numbers have 7 to 15 digits after the +. Check the number carefully; validation is limited right now.` }
  }
  const cc = callingCodeOf(region)
  if (cc && digits.length >= 7 && digits.length <= 15) {
    return { ok: true, limited: true, e164: '+' + cc + digits, display: input, country: region, ext }
  }
  return { ok: false, limited: true, reason: 'Add the country code with a leading + (for example +44 …), or pick a country Clarity knows. Validation is limited right now, so check the number carefully.' }
}

/**
 * Normalize using the full library when it has loaded, else the basic
 * fallback. Same result shape as src/phone/phone.mjs normalizePhone,
 * plus `limited: true` when the fallback produced the answer.
 */
export function normalizePhoneInput(raw, region = 'US') {
  return lib ? withLib(lib, raw, region) : fallback(raw, region)
}

export const LIMITED_NOTE = "Number validation is limited right now — check the number carefully. (The full validation library couldn't load; basic checks still apply and saving is not blocked.)"
