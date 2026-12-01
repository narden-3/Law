import { useState } from 'react'
import { api } from '../api.js'

export default function Feedback({ lawyerId, onReviewed }) {
  const [f, setF] = useState({ booking: '', phone: '', rating: 5, comment: '' })
  const [msg, setMsg] = useState({ text: '', bad: false })
  const [busy, setBusy] = useState(false)
  const [complaint, setComplaint] = useState(null)
  const set = k => e => setF({ ...f, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setMsg({ text: '', bad: false })
    try {
      await api('/public/reviews', { method: 'POST', body: { ...f, rating: Number(f.rating) } })
      setMsg({ text: 'تم إرسال تقييمك، شكرًا ليك', bad: false })
      setF({ booking: '', phone: '', rating: 5, comment: '' })
      onReviewed?.()
    } catch (x) { setMsg({ text: x.message, bad: true }) } finally { setBusy(false) }
  }

  async function sendComplaint(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await api('/public/complaints', { method: 'POST', body: { ...complaint, lawyer_id: Number(lawyerId) } })
      setComplaint(null); setMsg({ text: 'وصلتنا شكواك وهنراجعها', bad: false })
    } catch (x) { setMsg({ text: x.message, bad: true }) } finally { setBusy(false) }
  }

  return (
    <section className="card stack">
      <h2>اكتب تقييمًا</h2>
      <p className="muted">التقييم متاح لمن حجز استشارة فقط — اكتب رقم الحجز والموبايل اللي حجزت بيهم.</p>
      <form className="stack" onSubmit={submit}>
        <input className="in" required placeholder="رقم الحجز (BK-XXXXXXXX)" aria-label="رقم الحجز" dir="ltr" value={f.booking} onChange={set('booking')} />
        <input className="in" required placeholder="رقم الموبايل" aria-label="رقم الموبايل" inputMode="tel" dir="ltr" value={f.phone} onChange={set('phone')} />
        <label>التقييم
          <select className="in" value={f.rating} onChange={set('rating')}>{[5, 4, 3, 2, 1].map(v => <option key={v} value={v}>{v} نجوم</option>)}</select>
        </label>
        <textarea className="in" required rows="3" placeholder="تعليقك" aria-label="تعليقك" value={f.comment} onChange={set('comment')} />
        <button className="btn" disabled={busy}>إرسال التقييم</button>
        {msg.text && <p role="status" className={msg.bad ? 'err' : 'ok'}>{msg.text}</p>}
      </form>
      {!complaint
        ? <button type="button" className="btn alt" onClick={() => setComplaint({ name: '', phone: '', body: '' })}>أبلغ عن مشكلة</button>
        : <form className="stack" onSubmit={sendComplaint}>
            <input className="in" required placeholder="الاسم" aria-label="الاسم" value={complaint.name} onChange={e => setComplaint({ ...complaint, name: e.target.value })} />
            <input className="in" required placeholder="رقم الموبايل" aria-label="رقم الموبايل" inputMode="tel" dir="ltr" value={complaint.phone} onChange={e => setComplaint({ ...complaint, phone: e.target.value })} />
            <textarea className="in" required rows="3" placeholder="اشرح المشكلة" aria-label="المشكلة" value={complaint.body} onChange={e => setComplaint({ ...complaint, body: e.target.value })} />
            <button className="btn" disabled={busy}>إرسال الشكوى</button>
          </form>}
    </section>
  )
}
