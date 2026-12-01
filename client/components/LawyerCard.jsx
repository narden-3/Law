import { Link } from 'react-router-dom'

export default function LawyerCard({ l }) {
  return (
    <article className="lawyer-card card">
      <div className="lawyer-card__top">
        <div className="avatar lg" aria-hidden="true">{l.name[0]}</div>
        <div>
          <h2>{l.name}</h2>
          <p className="muted">{l.specialty} · {l.city}</p>
        </div>
      </div>
      <p className="gold">★ {l.rating} <span className="muted">({l.reviews_count} تقييم)</span></p>
      <p className="lawyer-card__bio">{l.bio}</p>
      <div className="lawyer-card__bottom">
        <span><small>من</small> <b>{l.price_office} ج.م</b></span>
        <Link className="btn" to={`/lawyer/${l.id}`}>عرض الملف</Link>
      </div>
    </article>
  )
}
