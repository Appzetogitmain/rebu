import { useRef, useState } from 'react'
import { Copy, ImagePlus, X } from 'lucide-react'
import { useToast } from '../../hooks/useToast'
import { useStore } from '../../hooks/useStore'
import { api, errorText } from '../../api/client'
import { Button, Field, Input, Modal, Select, Switch, Textarea } from '../../components/ui'

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE = 8 * 1024 * 1024
const LANGS = ['Hindi', 'English', 'Marathi', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Gujarati', 'Punjabi', 'Urdu', 'Odia']

/** The form the team pastes into WhatsApp for a candidate to fill in and send back. */
export const WHATSAPP_FORM = `*REBU Host Registration Form*
Please fill in every line and send this message back, with your photos and ID.

1. Full name (as on ID):
2. Name to show in the app:
3. Mobile number (for REBU login):
4. Date of birth (DD/MM/YYYY):
5. City and state:
6. Languages you speak:
7. Agency name or code (if an agency referred you):
8. ID type (Aadhaar / PAN / Passport / Driving licence):
9. Last 4 digits of the ID number:
10. A few lines about yourself:

Also send:
• 2–3 clear photos of yourself (face visible, no filters)
• A photo of your ID (front)
• A selfie holding your ID

By sending this form you confirm you are 18 or older and agree to the REBU Terms of Service and Community Guidelines. Your account is activated only after the REBU team checks your details.`

const age = dob => (dob ? Math.floor((Date.now() - new Date(dob)) / (365.25 * 864e5)) : null)

/**
 * WhatsApp route: after the team has checked a candidate's form and ID on
 * WhatsApp, this creates (or upgrades) her account and activates her as a host.
 */
export default function RegisterHost({ open, agencies, onClose, onDone }) {
  const toast = useToast()
  const { db } = useStore()
  const rules = db.config.settings?.hostApply || {}
  const idTypes = rules.idTypes?.length ? rules.idTypes : ['Aadhaar', 'PAN', 'Passport', 'Driving licence']
  const level1 = (db.config.hostLevels || []).find(l => l.level === 1)
  const cap = level1?.maxRate ?? 10000
  const [f, setF] = useState({
    phone: '',
    name: '',
    dob: '',
    city: '',
    languages: ['Hindi'],
    bio: '',
    photos: [],
    agencyId: '',
    video: String(Math.min(40, cap)),
    voice: String(Math.min(20, cap)),
    idType: idTypes[0],
    idLast4: '',
    notes: '',
    confirmed: false,
  })
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef(null)
  const set = patch => setF(x => ({ ...x, ...patch }))
  const minAge = rules.minAge || 18
  const years = age(f.dob)

  const errors = {
    phone: !/^[6-9]\d{9}$/.test(f.phone) ? '10-digit mobile number, no +91' : null,
    name: f.name.trim().length < 2 ? 'Required' : null,
    dob: !f.dob ? 'Required' : years < minAge ? `Must be ${minAge} or older (age ${years})` : null,
    city: f.city.trim().length < 2 ? 'Required' : null,
    languages: !f.languages.length ? 'Pick at least one' : null,
    photos: !f.photos.length ? 'Add at least one photo' : null,
    video: !(Number(f.video) >= 1 && Number(f.video) <= cap) ? `1–${cap} coins/min` : null,
    voice: !(Number(f.voice) >= 1 && Number(f.voice) <= cap) ? `1–${cap} coins/min` : null,
    idLast4: !/^[A-Za-z0-9]{4}$/.test(f.idLast4) ? '4 letters or digits' : null,
    confirmed: !f.confirmed ? 'Tick this once you’ve checked the form and ID' : null,
  }
  const valid = Object.values(errors).every(e => !e)
  const err = k => (touched ? errors[k] : null)

  const upload = async file => {
    if (!file) return
    if (!IMAGE_TYPES.includes(file.type)) return toast('Use a JPEG, PNG or WebP image.', 'error')
    if (file.size > MAX_IMAGE) return toast('Images can be up to 8 MB.', 'error')
    setUploading(true)
    try {
      const { url } = await api.upload('/admin/uploads', file)
      setF(x => ({ ...x, photos: [...x.photos, url].slice(0, 6) }))
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setUploading(false)
    }
  }

  const submit = async () => {
    setTouched(true)
    if (!valid) return
    setBusy(true)
    try {
      await api.post('/admin/hosts/register', {
        phone: f.phone,
        name: f.name.trim(),
        gender: 'Female',
        dob: f.dob,
        city: f.city.trim(),
        languages: f.languages,
        bio: f.bio.trim(),
        photos: f.photos,
        agencyId: f.agencyId || null,
        rates: { video: Number(f.video), voice: Number(f.voice) },
        idType: f.idType,
        idLast4: f.idLast4.toUpperCase(),
        notes: f.notes.trim(),
        confirmed: true,
      })
      toast(`${f.name.trim()} is now a host. She can sign in with ${f.phone}.`)
      onDone()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const copyForm = async () => {
    try {
      await navigator.clipboard.writeText(WHATSAPP_FORM)
      toast('Registration form copied. Paste it into the WhatsApp chat.')
    } catch {
      toast('Couldn’t copy. Select the text in the help box instead.', 'error')
    }
  }

  const toggleLang = l => set({ languages: f.languages.includes(l) ? f.languages.filter(x => x !== l) : [...f.languages, l] })
  const activeAgencies = agencies.filter(a => a.status === 'active')

  return (
    <Modal
      open={open}
      wide
      title="Register host (WhatsApp)"
      onClose={onClose}
      footer={
        <>
          <Button icon={Copy} onClick={copyForm} style={{ marginRight: 'auto' }}>
            Copy form for WhatsApp
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy || uploading || (touched && !valid)}>
            {busy ? 'Activating…' : 'Activate host'}
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <p className="a-small a-muted" style={{ margin: 0 }}>
          For candidates who sent the registration form over WhatsApp. Check her details, photos and ID there first, then fill this in. She becomes an active host straight away and signs in with
          her mobile number.
        </p>
        <div className="a-grid c2">
          <Field label="Mobile number" error={err('phone')} hint="She signs in to REBU with this number.">
            <Input className="a-mono" inputMode="numeric" maxLength={10} value={f.phone} onChange={e => set({ phone: e.target.value.replace(/\D/g, '') })} placeholder="9876543210" autoFocus />
          </Field>
          <Field label="Name shown in the app" error={err('name')}>
            <Input value={f.name} onChange={e => set({ name: e.target.value })} maxLength={40} />
          </Field>
          <Field label="Date of birth" error={err('dob')} hint={years !== null && !errors.dob ? `Age ${years}` : `${minAge}+ only`}>
            <Input type="date" value={f.dob} onChange={e => set({ dob: e.target.value })} />
          </Field>
          <Field label="City" error={err('city')}>
            <Input value={f.city} onChange={e => set({ city: e.target.value })} maxLength={60} />
          </Field>
        </div>

        <Field label="Languages" error={err('languages')}>
          <div className="a-row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {LANGS.map(l => (
              <Button key={l} size="sm" variant={f.languages.includes(l) ? 'primary' : 'ghost'} onClick={() => toggleLang(l)}>
                {l}
              </Button>
            ))}
          </div>
        </Field>

        <Field label="Photos" error={err('photos')} hint="The photos she sent on WhatsApp. The first one is her main photo.">
          <div className="a-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {f.photos.map((p, i) => (
              <div key={p} style={{ position: 'relative' }}>
                <img src={p} alt="" style={{ width: 72, height: 90, objectFit: 'cover', borderRadius: 8 }} />
                <button
                  type="button"
                  aria-label="Remove photo"
                  onClick={() => set({ photos: f.photos.filter((_, j) => j !== i) })}
                  style={{ position: 'absolute', top: 2, right: 2, border: 0, borderRadius: 10, background: 'rgba(0,0,0,.6)', color: '#fff', width: 20, height: 20, display: 'grid', placeItems: 'center', cursor: 'pointer' }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            {f.photos.length < 6 ? (
              <Button icon={ImagePlus} onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? 'Uploading…' : 'Add photo'}
              </Button>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_TYPES.join(',')}
              hidden
              onChange={e => {
                upload(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
        </Field>

        <div className="a-grid c2">
          <Field label="Agency" hint="Leave empty if she joined without an agency.">
            <Select value={f.agencyId} onChange={e => set({ agencyId: e.target.value })} options={[{ value: '', label: 'No agency' }, ...activeAgencies.map(a => ({ value: a.id, label: `${a.name} (${a.code})` }))]} />
          </Field>
          <div className="a-grid c2">
            <Field label="Video price" error={err('video')} hint={`coins/min, max ${cap}`}>
              <Input type="number" min="1" max={cap} value={f.video} onChange={e => set({ video: e.target.value })} />
            </Field>
            <Field label="Voice price" error={err('voice')} hint={`coins/min, max ${cap}`}>
              <Input type="number" min="1" max={cap} value={f.voice} onChange={e => set({ voice: e.target.value })} />
            </Field>
          </div>
          <Field label="ID type">
            <Select value={f.idType} onChange={e => set({ idType: e.target.value })} options={idTypes} />
          </Field>
          <Field label="Last 4 of ID number" error={err('idLast4')} hint="Only these 4 are saved. The ID photo stays on WhatsApp.">
            <Input className="a-mono" maxLength={4} value={f.idLast4} onChange={e => set({ idLast4: e.target.value.replace(/[^A-Za-z0-9]/g, '') })} />
          </Field>
        </div>

        <Field label="About her (shown on her profile)">
          <Textarea rows={2} maxLength={300} value={f.bio} onChange={e => set({ bio: e.target.value })} />
        </Field>
        <Field label="Internal notes" hint="Only admins see this, e.g. who referred her or when the form arrived.">
          <Textarea rows={2} maxLength={500} value={f.notes} onChange={e => set({ notes: e.target.value })} />
        </Field>

        <Field error={err('confirmed')}>
          <label className="a-row" style={{ gap: 10, cursor: 'pointer' }}>
            <Switch checked={f.confirmed} onChange={v => set({ confirmed: v })} />
            <span>
              I checked her filled form, her photos and her ID on WhatsApp, and she is {minAge} or older{rules.womenOnly !== false ? ' and a woman' : ''}.
            </span>
          </label>
        </Field>
      </div>
    </Modal>
  )
}
