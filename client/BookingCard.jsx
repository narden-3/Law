import { useState } from 'react'
import { api, useApi } from './api.js'

const today = () => new Date().toISOString().slice(0, 10)

export default function BookingCard({ lawyer }) {
  const [kind, setKind] = useState('office')
  const [date, setDate] = useState('')
  const [slot, setSlot] = useState(null)
  const [who, setWho] = useState({ name: '', phone: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(null)
  const slots = useApi(date ? `/public/lawyers/${lawyer.id}/slots?date=${date}` : null)
  const price = kind === 'online' ? lawyer.price_online : lawyer.price_office

  async function submit(e) {
    e.preventDefault(); setErr('')
    if (!slot) return setErr('اختار الميعاد الأول')
    if (!who.name.trim() || !/^[0-9+]{8,15}$/.test(who.phone.trim())) return setErr('اكتب الاسم ورقم موبايل صحيح')
    setBusy(true)
    try {
      const a = await api('/public/bookings', { method: 'POST', body: { lawyer_id: lawyer.id, starts_at: slot, kind, ...who } })
      // dev stub: production should redirect to the payment gateway and confirm via webhook
      setDone(await api(`/public/bookings/${a.id}/pay`, { method: 'POST' }))
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  if (done) return (
    <div className="card stack" role="status">
      <h2 className="ok">تم الحجز ✓</h2>
      <p>رقم الحجز: <b>{done.id}</b> — {done.starts_at.replace('T', ' ').slice(0, 16)}</p>
      {done.zoom_url && <a className="btn" href={done.zoom_url} target="_blank" rel="noopener noreferrer">رابط الاستشارة (Zoom)</a>}
      <p className="muted">احتفظ برقم الحجز عشان تقيّم المحامي بعد الاستشارة.</p>
    </div>
  )

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>احجز استشارة</h2>
      <div className="row" role="group" aria-label="نوع الاستشارة">
        {[['office', 'في المكتب'], ['online', 'أونلاين']].map(([k, v]) => (
          <button type="button" key={k} className={'btn alt' + (kind === k ? ' sel' : '')} aria-pressed={kind === k}
            style={{ flex: 1 }} onClick={() => setKind(k)}>{v}</button>
        ))}
      </div>
      <input type="date" className="in" aria-label="اليوم" min={today()} value={date} onChange={e => { setDate(e.target.value); setSlot(null) }} />
      <div className="row" aria-live="polite">
        {slots.loading && <p className="muted">بنجيب المواعيد…</p>}
        {slots.error && <p className="err">{slots.error}</p>}
        {slots.data?.map(t => (
          <button type="button" key={t} className={'btn alt' + (slot === t ? ' sel' : '')} aria-pressed={slot === t} onClick={() => setSlot(t)}>{t.slice(11, 16)}</button>
        ))}
        {slots.data?.length === 0 && <p className="muted">مفيش مواعيد في اليوم ده</p>}
      </div>
      <input className="in" placeholder="الاسم" aria-label="الاسم" value={who.name} onChange={e => setWho({ ...who, name: e.target.value })} />
      <input className="in" placeholder="رقم الموبايل" aria-label="رقم الموبايل" inputMode="tel" dir="ltr" value={who.phone} onChange={e => setWho({ ...who, phone: e.target.value })} />
      <div className="row between"><span className="muted">سعر الاستشارة</span><b>{price} ج.م</b></div>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn" disabled={busy}>{busy ? 'جاري الحجز…' : 'احجز وادفع أونلاين'}</button>
    </form>
  )
}
