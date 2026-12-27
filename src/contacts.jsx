import { useEffect, useRef, useState } from 'preact/hooks'
import { token, unlockBackup, lockBackup } from './crypto.mjs'
import { Icon, Button, Warning, Modal, download } from './ui.jsx'
import {
  fields, labelFor, cleanContact, readContacts, writeContacts, digitsOf
} from './contacts-store.mjs'
import { parseVCard, classifyRecord, MAX_VCF_BYTES } from './contacts/vcard.mjs'
import {
  COUNTRIES, normalizePhoneInput, loadPhoneLib, phoneLibState,
  rememberedRegion, rememberRegion, LIMITED_NOTE
} from './phone/phone-browser.mjs'

export { readContacts } from './contacts-store.mjs'

const clean = cleanContact
const PICKER_USED_KEY = 'clarity-contacts-picker-used'
const STATUS_LABEL = { new: 'New', 'already-added': 'Already added', 'needs-review': 'Needs review', 'no-number': 'No number' }

export function Contacts({ call, group }) {
  const [contacts, setContacts] = useState(readContacts)
  const [query, setQuery] = useState('')
  const [person, setPerson] = useState({})
  const [view, setView] = useState('')
  const [err, setErr] = useState('')
  const [password, setPassword] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [region, setRegion] = useState(rememberedRegion)
  const [phoneForm, setPhoneForm] = useState({ name: '', number: '', ext: '', country: rememberedRegion() })
  const [libState, setLibState] = useState(phoneLibState)
  const [importItems, setImportItems] = useState([])
  const [importNote, setImportNote] = useState('')
  const [lastImport, setLastImport] = useState(null)
  const [pickerUsed, setPickerUsed] = useState(() => { try { return !!localStorage.getItem(PICKER_USED_KEY) } catch { return false } })
  const [copied, setCopied] = useState(false)
  const vcfInput = useRef()
  const pickerSupported = typeof navigator !== 'undefined' && !!navigator.contacts?.select
  const matrixConfigured = (() => { try { return !!localStorage.getItem('clarity-matrix-homeserver') } catch { return false } })()

  useEffect(() => {
    if (view !== 'phone') return
    loadPhoneLib().then(() => setLibState(phoneLibState()))
  }, [view])

  function save(next) {
    try {
      if (JSON.stringify(readContacts()) !== JSON.stringify(contacts)) throw Error('Contacts changed. Reopen Contacts and try again.')
      writeContacts(localStorage, next)
      setContacts(next)
      return true
    } catch (e) {
      setErr(e.name === 'Error' ? e.message : 'Cannot save. Check your browser storage settings.')
      return false
    }
  }
  function show(next = '', record = {}) {
    setView(next); setPerson(record); setPassword(''); setFile(null); setErr(''); setStatus('')
  }
  function patchPerson(patch) {
    const next = contacts.map(c => c.id === person.id ? { ...c, ...patch } : c)
    if (save(next)) setPerson({ ...person, ...patch })
  }
  async function submit(e) {
    e.preventDefault()
    try {
      const draft = { ...person }
      if ((draft.phone || '').trim()) {
        await loadPhoneLib(); setLibState(phoneLibState())
        const r = normalizePhoneInput(draft.phone, draft.phoneCountry || region)
        if (!r.ok) { setErr(r.reason); return }
        draft.phone = r.e164
        draft.phoneDisplay = r.display
        draft.phoneCountry = r.country || draft.phoneCountry || ''
        if (r.ext && !draft.phoneExt) draft.phoneExt = r.ext
      }
      const item = clean(draft)
      if (save(person.id ? contacts.map(c => c.id === item.id ? item : c) : [...contacts, item])) {
        setQuery(''); show()
      }
    } catch (e) { setErr(e.message) }
  }
  async function backup(e) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      if (file) {
        const data = Array.isArray(file) ? file : await unlockBackup(file, password)
        if (!Array.isArray(data) || !data.length || data.length > 5000) throw Error('Choose a valid Clarity contacts file.')
        const next = [...contacts]
        const seen = new Set(next.map(c => JSON.stringify({ ...c, id: '' })))
        for (const raw of data) {
          const item = clean(raw)
          const hash = JSON.stringify({ ...item, id: '' })
          if (!seen.has(hash)) next.push({ ...item, id: token(12) })
          seen.add(hash)
        }
        if (save(next)) {
          show()
          setStatus('Imported ' + (next.length - contacts.length) + ' new contacts. Existing contacts were kept.')
        }
      } else {
        const data = await lockBackup(contacts, password)
        download(data, 'contacts')
        show()
        setStatus('Encrypted backup created. Keep your password safe.')
      }
    } catch (e) { setErr(e.message) }
    finally { setBusy(false) }
  }

  // ---- Phone-first add flows ----
  function openPhone(prefill = '') {
    setPhoneForm({ name: '', number: prefill, ext: '', country: region })
    setErr('')
    setView('phone')
  }
  async function submitPhone(e) {
    e.preventDefault()
    setErr('')
    await loadPhoneLib(); setLibState(phoneLibState())
    const r = normalizePhoneInput(phoneForm.number, phoneForm.country)
    if (!r.ok) { setErr(r.reason); return }
    const dup = contacts.find(c => c.phone && c.phone === r.e164)
    if (dup) { setErr('That number is already saved for ' + labelFor(dup) + '.'); return }
    try {
      const item = clean({
        name: phoneForm.name.trim(), phone: r.e164, phoneDisplay: r.display,
        phoneCountry: r.country || phoneForm.country, phoneExt: phoneForm.ext.trim() || r.ext || ''
      })
      rememberRegion(phoneForm.country)
      setRegion(phoneForm.country)
      if (save([...contacts, item])) show('detail', item)
    } catch (e2) { setErr(e2.message) }
  }
  async function pickFromPhone() {
    let picked
    try {
      picked = await navigator.contacts.select(['name', 'tel'], { multiple: true })
    } catch (e) {
      // Cancel is normal and silent; only real denials get a message.
      if (e?.name !== 'AbortError') setErr("Contact access wasn't allowed — you can still add by number or import a file.")
      return
    }
    try { localStorage.setItem(PICKER_USED_KEY, '1') } catch { /* private mode */ }
    setPickerUsed(true)
    if (!picked?.length) { setStatus('No contacts selected.'); setView(''); return }
    startImport(picked.map(p => ({
      name: Array.isArray(p.name) ? p.name[0] || null : p.name || null,
      numbers: (p.tel || []).map(t => ({ raw: t, label: 'other' }))
    })))
  }
  async function onVcfFile(e) {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    if (f.size > MAX_VCF_BYTES) { setErr('That file is over 2 MB. Export a smaller contacts file and try again.'); return }
    try {
      const { records, errors } = parseVCard(await f.text())
      startImport(records, errors.length ? errors.length + ' record(s) could not be read and were skipped.' : '')
    } catch { setErr('That file could not be read as contacts (.vcf).') }
  }
  function startImport(records, note = '') {
    const normalize = raw => normalizePhoneInput(raw, region)
    const items = records.map(record => {
      const c = classifyRecord(record, contacts, normalize)
      return { record, ...c, include: c.status === 'new',
        checked: c.numbers.map(n => !!n.valid) }
    })
    setImportItems(items)
    setImportNote(note)
    setErr('')
    setView('import')
  }
  function saveImport() {
    const created = []
    let skipped = 0
    for (const item of importItems) {
      const chosen = item.numbers.filter((n, i) => item.include && item.checked[i] && n.valid)
      if (!item.include || !chosen.length) { skipped++; continue }
      for (const n of chosen) {
        try {
          created.push(clean({ name: (item.record.name || '').trim(), phone: n.e164, phoneDisplay: n.display || '' }))
        } catch { skipped++ }
      }
    }
    if (!created.length) { setErr('Nothing was selected to save.'); return }
    if (save([...contacts, ...created])) {
      setLastImport({ ids: created.map(c => c.id) })
      setImportItems([])
      show()
      setStatus('Added ' + created.length + ' contact' + (created.length === 1 ? '' : 's') +
        (skipped ? '. Skipped ' + skipped + '.' : '.'))
    }
  }
  function undoImport() {
    const current = readContacts()
    if (!current || !lastImport) return
    if (save(current.filter(c => !lastImport.ids.includes(c.id)))) {
      setLastImport(null)
      setStatus('Import undone. The contacts added by that import were removed.')
    }
  }

  if (!contacts) return <main class="people"><Warning>Contacts are unavailable. Check browser storage permissions. Your existing data hasn’t been changed.</Warning></main>
  const q = query.trim().toLowerCase()
  const qDigits = digitsOf(query)
  const results = contacts.filter(c => !q ||
      labelFor(c).toLowerCase().includes(q) || (c.phoneDisplay || '').toLowerCase().includes(q) ||
      Object.keys(fields).some(f => (c[f] || '').toLowerCase().includes(q)) ||
      (qDigits.length >= 3 && digitsOf(c.phone).includes(qDigits)))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || labelFor(a).localeCompare(labelFor(b)))
  const offer = (() => {
    if (!q || results.some(c => (c.name || '').toLowerCase() === q)) return null
    const r = normalizePhoneInput(query, region)
    if (!r.ok || contacts.some(c => c.phone === r.e164)) return null
    return r
  })()
  const digits = person.phone?.replace(/[^\d+]/g, '')
  const inviteUrl = location.origin + location.pathname
  const inviteText = 'Join me on Clarity for private messages and video calls. Open this link to get started: ' + inviteUrl
  const title = { backup: 'Contact backups', edit: person.id ? 'Edit contact' : 'Add contact', detail: labelFor(person),
    delete: 'Remove contact?', add: 'Add a contact', phone: 'Enter phone number', import: 'Review contacts', invite: 'Invite to Clarity' }
  const importSelected = importItems.reduce((n, item) => n + (item.include ? item.checked.filter((c, i) => c && item.numbers[i].valid).length : 0), 0)

  return <main class="people">
    <div class="row between"><h1>Contacts</h1>
      <button class="primary" onClick={() => { setErr(''); setView('add') }}><Icon name="UserRoundPlus"/> + Add</button>
    </div>
    <p>Saved only in this browser. Each private call gets a fresh link.</p>
    {contacts.length > 0 && <label class="search"><Icon name="Search"/><input type="search" value={query} onInput={e => setQuery(e.target.value)} placeholder="Search name or phone number" aria-label="Search name or phone number"/></label>}
    {status && <p role="status">{status}{lastImport && <> <button class="text-action" onClick={undoImport}>Undo</button></>}</p>}
    {!view && <Warning>{err}</Warning>}
    {offer && <div class="person"><span>Add this number?</span>
      <button class="secondary" onClick={() => openPhone(query.trim())}>Add {offer.display}</button></div>}
    {!results.length && !offer && <div class="no-contacts"><Icon name="BookUser" size={36}/><h3>{contacts.length ? 'No matches' : 'Keep your people close'}</h3>
      <p>{contacts.length ? 'Try a different name or phone number.' : 'Add a name to get started, or import your Clarity contacts below.'}</p></div>}
    {results.map(c => <div class="person" key={c.id}>
      <button class="name" onClick={() => show('detail', c)}><span class="avatar">{labelFor(c).replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'}</span>
        <span>{labelFor(c)}{c.syncState === 'on' && <span class="chip">⇅ Synced</span>}{c.blocked && <span class="chip">Blocked</span>}</span></button>
      <Button icon="Star" label={c.favorite ? 'Unpin contact' : 'Pin contact'} aria-pressed={c.favorite} className={c.favorite ? 'favorite' : ''}
        onClick={() => save(contacts.map(r => r.id === c.id ? { ...c, favorite: !c.favorite } : r))}/>
      <Button icon="Video" label={'Call ' + labelFor(c)} className="soft" onClick={() => call(c)}/>
      <Button icon="Ellipsis" label={'Details for ' + labelFor(c)} onClick={() => show('detail', c)}/>
    </div>)}
    <button class="text-action" onClick={() => show('backup')}><Icon name="Download" size={17}/> Import or export contacts</button>
    <input type="file" ref={vcfInput} accept=".vcf,text/vcard" hidden onChange={onVcfFile}/>
    {view && <Modal title={title[view]} close={() => show()}>
      {view === 'add' && <>
        <div class="options">
          {pickerSupported
            ? <button onClick={pickFromPhone}><Icon name="BookUser"/><span><strong>{pickerUsed ? 'Refresh selected contacts' : 'Choose from phone'}</strong><br/><span class="small">Pick people from your phone's contacts. One-time selection — nothing is copied until you review it.</span></span></button>
            : <button disabled><Icon name="BookUser"/><span><strong>Choose from phone</strong><br/><span class="small">Not supported in this browser — add by number or import a contacts file instead.</span></span></button>}
          <button onClick={() => openPhone()}><Icon name="Phone" /><span><strong>Enter phone number</strong><br/><span class="small">Type or paste a number — the name is optional.</span></span></button>
          <button onClick={() => vcfInput.current?.click()}><Icon name="Download"/><span><strong>Import contacts (.vcf)</strong><br/><span class="small">Read a contacts file from this device. You preview everything before anything is saved.</span></span></button>
        </div>
        <p class="small">You choose who to add. Your address book stays on this device.</p>
      </>}
      {view === 'phone' && <form onSubmit={submitPhone}>
        {libState !== 'ready' && <p class="small">{libState === 'loading' ? 'Loading full number validation…' : LIMITED_NOTE}</p>}
        <label class="field">Country
          <select value={phoneForm.country} onChange={e => setPhoneForm({ ...phoneForm, country: e.target.value })}>
            {COUNTRIES.map(c => <option value={c.code}>{c.name} (+{c.calling})</option>)}
          </select>
        </label>
        <label class="field">Phone number
          <input type="tel" autoComplete="tel" value={phoneForm.number} onInput={e => setPhoneForm({ ...phoneForm, number: e.target.value })} placeholder="Phone number"/>
        </label>
        <label class="field">Extension (optional)
          <input type="tel" value={phoneForm.ext} onInput={e => setPhoneForm({ ...phoneForm, ext: e.target.value })} maxLength={6}/>
        </label>
        <label class="field">Name (optional)
          <input type="text" value={phoneForm.name} onInput={e => setPhoneForm({ ...phoneForm, name: e.target.value })} maxLength={160}/>
        </label>
        <button class="primary full">Save contact</button>
      </form>}
      {view === 'import' && <>
        {importNote && <p class="small">{importNote}</p>}
        {!importItems.length && <p>No contacts were found in that selection.</p>}
        {importItems.map((item, i) => <div class="import-item" key={i}>
          <label class="checkbox"><input type="checkbox" checked={item.include} disabled={!item.numbers.some(n => n.valid)}
            onChange={e => setImportItems(importItems.map((x, j) => j === i ? { ...x, include: e.target.checked } : x))}/>
            <strong>{item.record.name || 'No name'}</strong> <span class="chip">{STATUS_LABEL[item.status]}</span></label>
          {item.reason && <p class="small">{item.reason}</p>}
          {item.numbers.map((n, j) => <label class="checkbox" key={j}>
            <input type="checkbox" checked={item.checked[j]} disabled={!n.valid}
              onChange={e => setImportItems(importItems.map((x, k) => k === i ? { ...x, checked: x.checked.map((c, m) => m === j ? e.target.checked : c) } : x))}/>
            {n.display || n.raw} <span class="small">({n.label}){n.valid ? '' : ' — ' + (n.reason || 'invalid number')}</span>
          </label>)}
        </div>)}
        <p class="small">Only names and phone numbers were read. Photos, emails, notes and other fields were ignored. Matches are by number only — nothing is merged by name.</p>
        <button class="primary full" disabled={!importSelected} onClick={saveImport}>Save selected ({importSelected})</button>
      </>}
      {view === 'invite' && <>
        <p class="small">This is the exact invitation. It contains the app address only — no names and none of your private notes — and nothing is sent until you share it or send it from the SMS composer yourself. Cancelling leaves the contact saved.</p>
        <p class="invite-text">{inviteText}</p>
        <div class="row stretch">
          {navigator.share && <button class="secondary" onClick={async () => {
            try { await navigator.share({ title: 'Clarity invitation', text: 'Join me on Clarity for private messages and video calls.', url: inviteUrl }) } catch { /* user cancelled */ }
          }}><Icon name="Share2"/> Share…</button>}
          {person.phone && <a class="secondary" href={'sms:' + person.phone + '?&body=' + encodeURIComponent(inviteText)}>Open SMS composer</a>}
          <button class="secondary" onClick={async () => {
            try { await navigator.clipboard.writeText(inviteText); setCopied(true); setTimeout(() => setCopied(false), 3000) } catch { setErr('Copy failed — select the invitation text and copy it manually.') }
          }}><Icon name={copied ? 'Check' : 'Copy'}/> {copied ? 'Copied' : 'Copy invitation'}</button>
        </div>
      </>}
      {view === 'edit' && <form onSubmit={submit}>
        {Object.entries(fields).map(([k, label]) => <label class="field">{label}{k !== 'name' && ' (optional)'}
          <input type={k === 'phone' ? 'tel' : k === 'email' ? 'email' : 'text'} required={false} value={person[k] || ''}
            onInput={e => setPerson({ ...person, [k]: e.target.value })} maxLength={k === 'notes' ? 1000 : 160}/>
        </label>)}
        <label class="field">Phone extension (optional)
          <input type="tel" value={person.phoneExt || ''} onInput={e => setPerson({ ...person, phoneExt: e.target.value })} maxLength={6}/>
        </label>
        <label class="field">Phone country (optional)
          <select value={person.phoneCountry || ''} onChange={e => setPerson({ ...person, phoneCountry: e.target.value })}>
            <option value="">Not set</option>
            {COUNTRIES.map(c => <option value={c.code}>{c.name} (+{c.calling})</option>)}
          </select>
        </label>
        <label class="checkbox"><input type="checkbox" checked={!!person.favorite} onChange={e => setPerson({ ...person, favorite: e.target.checked })}/> Pin to the top</label>
        <button class="primary full">Save contact</button>
      </form>}
      {view === 'detail' && <>
        {Object.entries(fields).slice(1).map(([k, label]) => person[k] && <p><strong>{label}</strong> · {k === 'phone' ? (person.phoneDisplay || person.phone) + (person.phoneExt ? ' ext. ' + person.phoneExt : '') : person[k]}</p>)}
        <button class="primary full" onClick={() => call(person)}><Icon name="Video"/> New private call</button>
        <div class="row wrap">
          {digits && <><a href={'tel:' + digits}>Phone</a><a href={'sms:' + digits}>Text</a><a href={'https://wa.me/' + digits.replace(/\D/g, '')} target="_blank" rel="noreferrer">WhatsApp</a></>}
          {person.email && <a href={'mailto:' + encodeURIComponent(person.email)}>Email</a>}
          {person.snapchat && <a href={'https://www.snapchat.com/add/' + encodeURIComponent(person.snapchat.replace(/^@/, ''))} target="_blank" rel="noreferrer">Snapchat</a>}
          {person.instagram && <a href={'https://www.instagram.com/' + encodeURIComponent(person.instagram.replace(/^@/, ''))} target="_blank" rel="noreferrer">Instagram</a>}
        </div>
        <button class="secondary full" onClick={() => group(person.room)}><Icon name="UsersRound"/> {person.room ? 'Original Jitsi room' : 'New Jitsi room'}</button>
        {!person.linkedMatrixId && <button class="secondary full" onClick={() => { setErr(''); setView('invite') }}><Icon name="Share2"/> Invite to Clarity</button>}
        <button class="secondary full" onClick={() => call(person)}><Icon name="Link2"/> Share private call link</button>
        <label class="checkbox"><input type="checkbox" checked={person.syncState === 'on'}
          onChange={e => patchPerson({ syncState: e.target.checked ? 'on' : 'off' })}/> Sync this contact</label>
        {person.syncState === 'on' && <p class="small">{matrixConfigured
          ? 'Sync applies when Saved messages (Matrix) is connected; until then your choice is recorded on this device only.'
          : 'Contact sync needs a Matrix account (Settings → Saved messages). Your choice is recorded on this device only.'}</p>}
        <label class="checkbox"><input type="checkbox" checked={!!person.muted} onChange={e => patchPerson({ muted: e.target.checked })}/> Mute notifications for this contact</label>
        <label class="checkbox"><input type="checkbox" checked={!!person.blocked} onChange={e => patchPerson({ blocked: e.target.checked })}/> Block on this device</label>
        {person.identityVerified && <div class="notice"><Icon name="ShieldCheck"/><span>Identity verified. Saved safety code: <output>{person.verifiedFingerprint}</output></span></div>}
        {person.identityVerified && <button class="text-action danger" onClick={() => patchPerson({ identityVerified: false, verifiedFingerprint: '' })}>Reset trust</button>}
        <div class="row stretch"><button class="secondary" onClick={() => show('edit', person)}>Edit</button>
          <button class="secondary danger" onClick={() => show('delete', person)}>Remove</button></div>
      </>}
      {view === 'delete' && <><p>Remove {labelFor(person)} from this browser?</p>
        <div class="row stretch"><button class="secondary" onClick={() => show()}>Cancel</button>
          <button class="primary red" onClick={() => { if (save(contacts.filter(c => c.id !== person.id))) show() }}>Remove</button></div></>}
      {view === 'backup' && <form onSubmit={backup}>
        <p>Export an encrypted file or import a new or older Clarity backup. Import skips exact duplicates and keeps your existing contacts.</p>
        <label class="field">Choose a file to import
          <input type="file" accept=".json,application/json" onChange={async e => {
            const f = e.target.files[0]
            setFile(null); setErr('')
            if (!f) return
            try {
              if (f.size > 5000000) throw Error()
              const data = JSON.parse(await f.text())
              if (!Array.isArray(data) && data?.format !== 'clarity-backup-v2') throw Error()
              setFile(data)
            } catch { e.target.value = ''; setErr('Choose a Clarity backup under 5 MB.') }
          }}/>
        </label>
        {!Array.isArray(file) && (file || contacts.length > 0) && <>
          <label class="field">Backup password<input type="password" value={password} required minLength={12} autoComplete={file ? 'current-password' : 'new-password'}
            onInput={e => setPassword(e.target.value)}/></label>
          <p class="small">Use at least 12 characters. Lost passwords cannot be recovered.</p>
        </>}
        {(file || contacts.length > 0) && <button class="primary full" disabled={busy}>{file ? 'Import contacts' : 'Export encrypted backup'}</button>}
      </form>}
      <Warning>{err}</Warning>
    </Modal>}
  </main>
}
