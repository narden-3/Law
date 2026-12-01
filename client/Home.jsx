import { useEffect, useState } from 'react'
import { useApi } from './api.js'
import LawyerCard from './components/LawyerCard.jsx'

const SPECIALTIES = ['جنائي', 'مدني', 'أحوال شخصية', 'شركات', 'عقارات']

export default function Home() {
  const [f, setF] = useState({ specialty: '', city: '', q: '' })
  const [applied, setApplied] = useState(f)
  // debounce typing so we don't hit the API on every keystroke
  useEffect(() => { const t = setTimeout(() => setApplied(f), 350); return () => clearTimeout(t) }, [f])
  const { loading, data, error } = useApi('/public/lawyers?' + new URLSearchParams(applied))
  const set = k => e => setF({ ...f, [k]: e.target.value })

  return (
    <>
      <section className="hero">
        <h1>ابحث عن المحامي المناسب لقضيتك</h1>
        <p>قارن بين المحامين، اقرأ التقييمات، واحجز استشارتك أونلاين</p>
        <div className="card row">
          <input className="in" aria-label="اسم المحامي" placeholder="اسم المحامي" value={f.q} onChange={set('q')} />
          <select className="in" aria-label="التخصص" value={f.specialty} onChange={set('specialty')}>
            <option value="">كل التخصصات</option>{SPECIALTIES.map(s => <option key={s}>{s}</option>)}
          </select>
          <input className="in" aria-label="المدينة" placeholder="المدينة" value={f.city} onChange={set('city')} />
        </div>
      </section>
      <section className="wrap">
        <div className="row" style={{ marginBottom: 20 }}>
          {SPECIALTIES.map(s => (
            <button key={s} className={'tag chip' + (f.specialty === s ? ' on' : '')} aria-pressed={f.specialty === s}
              onClick={() => setF({ ...f, specialty: f.specialty === s ? '' : s })}>{s}</button>
          ))}
        </div>
        {error && <p className="err" role="alert">{error}</p>}
        <div className="grid" aria-busy={loading}>
          {loading && [1, 2, 3].map(i => <div key={i} className="skel" />)}
          {data?.map(l => <LawyerCard key={l.id} l={l} />)}
        </div>
        {data?.length === 0 && <p className="muted">مفيش نتايج، جرّب تغيّر الفلتر</p>}
      </section>
    </>
  )
}
