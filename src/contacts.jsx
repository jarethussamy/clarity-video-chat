import { useState } from 'preact/hooks'
import { token, unlockBackup, lockBackup } from './crypto.mjs'
import { Icon, Button, Warning, Modal, download } from './ui.jsx'

const key = 'clarity-contacts-v1'
const fields = { name: 'Name', phone: 'Phone', email: 'Email', snapchat: 'Snapchat', instagram: 'Instagram', notes: 'Notes' }
const clean = raw => {
  const record = {}
  for (const k in fields) {
    if (raw?.[k] != null && typeof raw[k] !== 'string') throw Error('Invalid contact data.')
    record[k] = (raw?.[k] || '').trim()
    if (record[k].length > 5000) throw Error('A contact field is too long.')
  }
  if (!record.name) throw Error('A contact needs a name.')
  return { ...record, favorite: !!raw.favorite, id: typeof raw.id === 'string' && raw.id ? raw.id : token(12),
    room: typeof raw.room === 'string' && /^[\w-]{5,160}$/.test(raw.room) ? raw.room : '' }
}
export function readContacts() {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(rows)) throw Error()
    return rows.map(clean)
  } catch { return null }
}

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
  function save(next) {
    try {
      if (JSON.stringify(readContacts()) !== JSON.stringify(contacts)) throw Error('Contacts changed. Reopen Contacts and try again.')
      localStorage.setItem(key, JSON.stringify(next))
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
  function submit(e) {
    e.preventDefault()
    try {
      const item = clean(person)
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
  if (!contacts) return <main class="people"><Warning>Contacts are unavailable. Check browser storage permissions. Your existing data hasn’t been changed.</Warning></main>
  const results = contacts.filter(c => Object.keys(fields).some(f => c[f].toLowerCase().includes(query.toLowerCase())))
    .sort((a,b) => Number(b.favorite)-Number(a.favorite) || a.name.localeCompare(b.name))
  const digits = person.phone?.replace(/[^\d+]/g,'')
  const title = { backup: 'Contact backups', edit: person.id ? 'Edit contact' : 'Add contact', detail: person.name, delete: 'Remove contact?' }
  return <main class="people">
    <div class="row between"><h1>Contacts</h1>
      <button class="primary" onClick={() => show('edit')}><Icon name="UserRoundPlus"/> Add contact</button>
    </div>
    <p>Saved only in this browser. Each private call gets a fresh link.</p>
    {contacts.length > 0 && <label class="search"><Icon name="Search"/><input type="search" value={query} onInput={e => setQuery(e.target.value)} placeholder="Search contacts" aria-label="Search contacts"/></label>}
    {status && <p role="status">{status}</p>}
    {!view && <Warning>{err}</Warning>}
    {!results.length && <div class="no-contacts"><Icon name="BookUser" size={36}/><h3>{contacts.length ? 'No matches' : 'Keep your people close'}</h3>
      <p>{contacts.length ? 'Try a different name or phone number.' : 'Add a name to get started, or import your Clarity contacts below.'}</p></div>}
    {results.map(c => <div class="person" key={c.id}>
      <button class="name" onClick={() => show('detail', c)}><span class="avatar">{c.name.split(/\s+/).slice(0,2).map(w => w[0]).join('').toUpperCase()}</span>
        <span>{c.name}</span></button>
      <Button icon="Star" label={c.favorite ? 'Unpin contact' : 'Pin contact'} aria-pressed={c.favorite} className={c.favorite ? 'favorite' : ''}
        onClick={() => save(contacts.map(r => r.id === c.id ? { ...c, favorite: !c.favorite } : r))}/>
      <Button icon="Video" label={'Call ' + c.name} className="soft" onClick={() => call(c)}/>
      <Button icon="Ellipsis" label={'Details for ' + c.name} onClick={() => show('detail', c)}/>
    </div>)}
    <button class="text-action" onClick={() => show('backup')}><Icon name="Download" size={17}/> Import or export contacts</button>
    {view && <Modal title={title[view]} close={() => show()}>
      {view === 'edit' && <form onSubmit={submit}>
        {Object.entries(fields).map(([k, label]) => <label class="field">{label}{k !== 'name' && ' (optional)'}
          <input type={k === 'phone' ? 'tel' : k === 'email' ? 'email' : 'text'} required={k === 'name'} value={person[k] || ''}
            onInput={e => setPerson({ ...person, [k]: e.target.value })} maxLength={k === 'notes' ? 1000 : 160}/>
        </label>)}
        <label class="checkbox"><input type="checkbox" checked={!!person.favorite} onChange={e => setPerson({ ...person, favorite: e.target.checked })}/> Pin to the top</label>
        <button class="primary full">Save contact</button>
      </form>}
      {view === 'detail' && <>
        {Object.entries(fields).slice(1).map(([k, label]) => person[k] && <p><strong>{label}</strong> · {person[k]}</p>)}
        <button class="primary full" onClick={() => call(person)}><Icon name="Video"/> New private call</button>
        <div class="row wrap">
          {digits && <><a href={'tel:'+digits}>Phone</a><a href={'sms:'+digits}>Text</a><a href={'https://wa.me/'+digits.replace(/\D/g,'')} target="_blank" rel="noreferrer">WhatsApp</a></>}
          {person.email && <a href={'mailto:' + encodeURIComponent(person.email)}>Email</a>}
          {person.snapchat && <a href={'https://www.snapchat.com/add/' + encodeURIComponent(person.snapchat.replace(/^@/,''))} target="_blank" rel="noreferrer">Snapchat</a>}
          {person.instagram && <a href={'https://www.instagram.com/' + encodeURIComponent(person.instagram.replace(/^@/,''))} target="_blank" rel="noreferrer">Instagram</a>}
        </div>
        <button class="secondary full" onClick={() => group(person.room)}><Icon name="UsersRound"/> {person.room ? 'Original Jitsi room' : 'New Jitsi room'}</button>
        <div class="row stretch"><button class="secondary" onClick={() => show('edit', person)}>Edit</button>
          <button class="secondary danger" onClick={() => show('delete', person)}>Remove</button></div>
      </>}
      {view === 'delete' && <><p>Remove {person.name} from this browser?</p>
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
            } catch { e.target.value=''; setErr('Choose a Clarity backup under 5 MB.') }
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
