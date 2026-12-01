import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useApi } from './api.js'
import BookingCard from './BookingCard.jsx'
import Feedback from './components/Feedback.jsx'

export default function Lawyer() {
  const { id } = useParams()
  const [v, setV] = useState(0) // bump to refetch after a review
  const { loading, data: l, error } = useApi(`/public/lawyers/${id}?v=${v}`)
  if (loading && !l) return <div className="wrap"><div className="skel" /></div>
  if (error) return <div className="wrap"><p className="err" role="alert">{error}</p></div>
  return (
    <div className="wrap two">
      <div className="main stack">
        <section className="card row" style={{ gap: 24 }}>
          <div className="avatar lg" aria-hidden="true">{l.name[0]}</div>
          <div><h1>{l.name}</h1><p className="muted">{l.specialty} · {l.city}</p><p className="gold">★ {l.rating} ({l.reviews_count} تقييم)</p></div>
        </section>
        <section className="card"><h2>نبذة</h2><p className="muted">{l.bio}</p></section>
        <section className="card"><h2>عنوان المكتب</h2><p className="muted">{l.address}</p></section>
        <section className="card stack"><h2>التقييمات والتعليقات</h2>
          {l.reviews.map(r => <p key={r.id}><b className="gold">★ {r.rating}</b> {r.author}: <span className="muted">{r.comment}</span></p>)}
          {l.reviews.length === 0 && <p className="muted">لسه مفيش تقييمات</p>}
        </section>
        <Feedback lawyerId={l.id} onReviewed={() => setV(v + 1)} />
      </div>
      <aside className="side"><BookingCard lawyer={l} /></aside>
    </div>
  )
}
