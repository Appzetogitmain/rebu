import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import './join.css'

// Host registration form behind a link the REBU team sends on WhatsApp
// (rebu.live/join/<code>). No login: the link itself is the key, and her REBU
// login number is the one the team created the link for.

const ageOf = dob => (dob ? Math.floor((Date.now() - new Date(dob)) / (365.25 * 864e5)) : null)
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const LANGS = ['Hindi', 'English', 'Marathi', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Gujarati', 'Punjabi', 'Urdu', 'Odia']

async function call(method, path, body, raw) {
  const res = await fetch(`${API}/api/join${path}`, {
    method,
    headers: raw ? { 'content-type': raw.type } : body ? { 'content-type': 'application/json' } : undefined,
    body: raw ? raw.blob : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const e = new Error(data?.error?.message || 'Something went wrong. Please try again.')
    e.status = res.status
    e.details = data?.error?.details
    throw e
  }
  return data
}

/** Phone photos are big: shrink to 1600 px JPEG before uploading. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * scale)
      c.height = Math.round(img.height * scale)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      c.toBlob(b => (b ? resolve(b) : reject(new Error('Couldn’t read that photo.'))), 'image/jpeg', 0.85)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('That file isn’t a photo we can read. Use a JPG or PNG.'))
    }
    img.src = url
  })
}

function PhotoPick({ label, hint, value, onChange, token, capture, required, multiple, max = 1 }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const list = multiple ? value : value ? [value] : []
  const pick = async files => {
    setErr(null)
    setBusy(true)
    try {
      const out = []
      for (const f of [...files].slice(0, max - list.length)) {
        const blob = await shrink(f)
        const { url } = await call('POST', `/${token}/upload`, null, { blob, type: 'image/jpeg' })
        out.push(url)
      }
      onChange(multiple ? [...list, ...out] : out[0] || value)
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="j-field">
      <label className="j-label">
        {label}
        {required ? <span className="j-req"> *</span> : null}
      </label>
      {hint ? <p className="j-hint">{hint}</p> : null}
      <div className="j-photos">
        {list.map((u, i) => (
          <div key={u} className="j-thumb">
            <img src={u} alt="" />
            <button type="button" aria-label="Remove" onClick={() => onChange(multiple ? list.filter((_, j) => j !== i) : '')}>
              ×
            </button>
          </div>
        ))}
        {list.length < max ? (
          <button type="button" className="j-add" onClick={() => ref.current?.click()} disabled={busy}>
            {busy ? 'Uploading…' : capture ? '📷 Take photo' : '+ Add photo'}
          </button>
        ) : null}
      </div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        multiple={multiple}
        {...(capture ? { capture: 'user' } : {})}
        onChange={e => {
          if (e.target.files?.length) pick(e.target.files)
          e.target.value = ''
        }}
      />
      {err ? <p className="j-error">{err}</p> : null}
    </div>
  )
}

export default function JoinPage() {
  const { token } = useParams()
  const [info, setInfo] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(false)
  const [submitErr, setSubmitErr] = useState(null)
  const [touched, setTouched] = useState(false)
  const [f, setF] = useState({
    name: '',
    dob: '',
    city: '',
    gender: 'Female',
    languages: ['Hindi'],
    bio: '',
    photos: [],
    selfie: '',
    idType: '',
    idLast4: '',
    idPhoto: '',
    agencyCode: '',
    video: '',
    voice: '',
    agree: false,
  })
  const set = patch => setF(x => ({ ...x, ...patch }))

  useEffect(() => {
    document.title = 'REBU · Host registration'
    call('GET', `/${token}`)
      .then(d => {
        setInfo(d)
        setF(x => ({
          ...x,
          name: d.name || '',
          idType: d.rules.idTypes[0] || '',
          video: String(d.rates.video[Math.floor((d.rates.video.length - 1) / 2)] ?? ''),
          voice: String(d.rates.voice[Math.floor((d.rates.voice.length - 1) / 2)] ?? ''),
        }))
      })
      .catch(e => setLoadErr(e))
  }, [token])

  if (loadErr) {
    return (
      <Shell>
        <div className="j-card j-center">
          <div className="j-icon">⚠️</div>
          <h2>{loadErr.status === 404 ? 'This link isn’t valid' : 'This link can’t be used'}</h2>
          <p>{loadErr.status === 404 ? 'Check that you opened the full link the REBU team sent you on WhatsApp.' : loadErr.message}</p>
        </div>
      </Shell>
    )
  }
  if (!info) {
    return (
      <Shell>
        <div className="j-card j-center">
          <p>Loading…</p>
        </div>
      </Shell>
    )
  }
  if (done) {
    return (
      <Shell>
        <div className="j-card j-center">
          <div className="j-icon">🎉</div>
          <h2>Form sent!</h2>
          <p>Thank you. The REBU team will check your details and photos, usually within 24 hours, and message you on WhatsApp.</p>
          <p>
            Once you’re approved, install the REBU app and sign in with <b>{done.phone}</b>. Your host account will be ready.
          </p>
        </div>
      </Shell>
    )
  }

  const { rules } = info
  const age = ageOf(f.dob)
  const errors = {
    name: f.name.trim().length < 2 ? 'Enter your name' : null,
    dob: !f.dob ? 'Enter your date of birth' : age < rules.minAge ? `You must be ${rules.minAge} or older` : null,
    city: f.city.trim().length < 2 ? 'Enter your city' : null,
    languages: !f.languages.length ? 'Pick at least one language' : null,
    photos: !f.photos.length ? 'Add at least one clear photo of yourself' : null,
    selfie: rules.requireSelfie && !f.selfie ? 'Take a selfie' : null,
    idLast4: rules.requireId && !/^[A-Za-z0-9]{4}$/.test(f.idLast4) ? 'Last 4 letters or digits of your ID' : null,
    idPhoto: rules.requireId && !f.idPhoto ? 'Add a photo of your ID' : null,
    agree: !f.agree ? 'Please confirm' : null,
  }
  const valid = Object.values(errors).every(e => !e)
  const err = k => (touched ? errors[k] : null)

  const submit = async () => {
    setTouched(true)
    setSubmitErr(null)
    if (!valid) {
      setSubmitErr('Please fix the fields marked in red.')
      return
    }
    setBusy(true)
    try {
      const r = await call('POST', `/${token}/submit`, {
        name: f.name.trim(),
        gender: rules.womenOnly ? 'Female' : f.gender,
        dob: f.dob,
        city: f.city.trim(),
        languages: f.languages,
        bio: f.bio.trim(),
        photos: f.photos,
        ...(f.selfie ? { selfie: f.selfie } : {}),
        ...(rules.requireId || f.idPhoto ? { id: { type: f.idType, last4: f.idLast4.toUpperCase(), ...(f.idPhoto ? { photo: f.idPhoto } : {}) } } : {}),
        agencyCode: info.agency ? info.agency.code : f.agencyCode.trim() || null,
        rates: { video: Number(f.video), voice: Number(f.voice) },
      })
      setDone(r)
      window.scrollTo(0, 0)
    } catch (e) {
      setSubmitErr(e.details?.length ? `${e.message} ${e.details.map(d => d.message).join(' · ')}` : e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell>
      <div className="j-card">
        <h1>Become a REBU host</h1>
        <p className="j-lead">
          Fill in this form{info.name ? `, ${info.name}` : ''}. The REBU team checks every form before activating a host account.
        </p>
        <div className="j-login">
          Your REBU login number: <b>{info.phone}</b>
          <span>This is the WhatsApp number you messaged us from.</span>
        </div>
        {info.agency ? (
          <div className="j-login">
            Agency: <b>{info.agency.name}</b>
          </div>
        ) : null}
      </div>

      <div className="j-card">
        <h3>About you</h3>
        <Field label="Your name (shown in the app)" error={err('name')} required>
          <input value={f.name} maxLength={40} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field label="Date of birth" error={err('dob')} required hint={`You must be ${rules.minAge} or older.`}>
          <input type="date" value={f.dob} onChange={e => set({ dob: e.target.value })} />
        </Field>
        <Field label="City" error={err('city')} required>
          <input value={f.city} maxLength={60} onChange={e => set({ city: e.target.value })} />
        </Field>
        {!rules.womenOnly ? (
          <Field label="Gender" required>
            <select value={f.gender} onChange={e => set({ gender: e.target.value })}>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Other">Not defined</option>
            </select>
          </Field>
        ) : null}
        <Field label="Languages you speak" error={err('languages')} required>
          <div className="j-chips">
            {LANGS.map(l => (
              <button
                key={l}
                type="button"
                className={f.languages.includes(l) ? 'on' : ''}
                onClick={() => set({ languages: f.languages.includes(l) ? f.languages.filter(x => x !== l) : [...f.languages, l].slice(0, 6) })}
              >
                {l}
              </button>
            ))}
          </div>
        </Field>
        <Field label="A few lines about yourself" hint="Shown on your profile. Don’t add phone numbers or social media.">
          <textarea rows={3} maxLength={300} value={f.bio} onChange={e => set({ bio: e.target.value })} />
        </Field>
      </div>

      <div className="j-card">
        <h3>Photos</h3>
        <PhotoPick label="Your photos" hint="1–4 clear photos of you, face visible, no filters. The first is your main photo." value={f.photos} onChange={photos => set({ photos })} token={token} multiple max={4} required />
        <PhotoPick label="Selfie" hint="Take a selfie now, so the team can check the photos are really you." value={f.selfie} onChange={selfie => set({ selfie })} token={token} capture required={rules.requireSelfie} />
        {touched && (errors.photos || errors.selfie) ? <p className="j-error">{errors.photos || errors.selfie}</p> : null}
      </div>

      <div className="j-card">
        <h3>ID check</h3>
        <p className="j-hint">Only the REBU team sees your ID. It is never shown on your profile.</p>
        <Field label="ID type" required={rules.requireId}>
          <select value={f.idType} onChange={e => set({ idType: e.target.value })}>
            {rules.idTypes.map(t => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Last 4 letters or digits of the ID number" error={err('idLast4')} required={rules.requireId}>
          <input maxLength={4} value={f.idLast4} onChange={e => set({ idLast4: e.target.value.replace(/[^A-Za-z0-9]/g, '') })} style={{ letterSpacing: 4 }} />
        </Field>
        <PhotoPick label="Photo of your ID (front)" value={f.idPhoto} onChange={idPhoto => set({ idPhoto })} token={token} required={rules.requireId} />
        {err('idPhoto') ? <p className="j-error">{err('idPhoto')}</p> : null}
      </div>

      <div className="j-card">
        <h3>Your call prices</h3>
        <p className="j-hint">Coins per minute that users pay to call you. You can change them later in the app.</p>
        <div className="j-row">
          <Field label="Video call">
            <select value={f.video} onChange={e => set({ video: e.target.value })}>
              {info.rates.video.map(r => (
                <option key={r} value={r}>
                  {r} coins/min
                </option>
              ))}
            </select>
          </Field>
          <Field label="Voice call">
            <select value={f.voice} onChange={e => set({ voice: e.target.value })}>
              {info.rates.voice.map(r => (
                <option key={r} value={r}>
                  {r} coins/min
                </option>
              ))}
            </select>
          </Field>
        </div>
        {!info.agency ? (
          <Field label="Agency code (only if an agency referred you)">
            <input value={f.agencyCode} maxLength={20} onChange={e => set({ agencyCode: e.target.value.toUpperCase() })} />
          </Field>
        ) : null}
      </div>

      <div className="j-card">
        <label className={`j-check ${err('agree') ? 'bad' : ''}`}>
          <input type="checkbox" checked={f.agree} onChange={e => set({ agree: e.target.checked })} />
          <span>
            I am {rules.minAge} or older, the photos and ID are mine, and I agree to the REBU{' '}
            <a href="/privacy.html" target="_blank" rel="noreferrer">
              Privacy Policy
            </a>{' '}
            and community rules.
          </span>
        </label>
        {submitErr ? <p className="j-error">{submitErr}</p> : null}
        <button type="button" className="j-submit" onClick={submit} disabled={busy}>
          {busy ? 'Sending…' : 'Send my form'}
        </button>
      </div>
    </Shell>
  )
}

function Field({ label, hint, error, required, children }) {
  return (
    <div className={`j-field ${error ? 'bad' : ''}`}>
      <label className="j-label">
        {label}
        {required ? <span className="j-req"> *</span> : null}
      </label>
      {hint ? <p className="j-hint">{hint}</p> : null}
      {children}
      {error ? <p className="j-error">{error}</p> : null}
    </div>
  )
}

function Shell({ children }) {
  return (
    <div className="j-page">
      <header className="j-head">
        <img src="/rebu_logo.jpeg" alt="REBU" />
        <span>Host registration</span>
      </header>
      <main className="j-main">{children}</main>
      <footer className="j-foot">REBU · Bharose Se Judi Har Baat</footer>
    </div>
  )
}
