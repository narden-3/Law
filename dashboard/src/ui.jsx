import { useEffect, useState } from 'react'

export const egp = n => Number(n || 0).toLocaleString('ar-EG') + ' ج.م'
export const dt = s => (s ? s.replace('T', ' ').slice(0, 16) : '—')
export const d = s => (s ? s.slice(0, 10) : '—')

export const STATUS = {
  confirmed: ['مؤكد', 'blue'], completed: ['تمت', 'green'], cancelled: ['ملغي', 'red'], no_show: ['لم يحضر', 'gray'], pending_payment: ['بانتظار الدفع', 'gray'],
  open: ['جارية', 'blue'], pending: ['معلّقة', 'amber'], won: ['كسبنا', 'green'], lost: ['خسرنا', 'red'], closed: ['مغلقة', 'gray'],
  active: ['نشط', 'green'], suspended: ['موقوف', 'red'], in_review: ['قيد المراجعة', 'amber'], resolved: ['تم الحل', 'green'], paid: ['مدفوع', 'green'], refunded: ['مسترد', 'gray'],
}
export const CASE_STATUSES = ['open', 'pending', 'won', 'lost', 'closed']
export const DOC_KINDS = { poa: 'توكيل', contract: 'عقد', case_paper: 'أوراق قضية', other: 'أخرى' }
export const ROLES = { owner: 'صاحب المكتب', lawyer: 'محامي', agent: 'وكيل', admin: 'مدير المنصة' }
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']

export const Badge = ({ s }) => { const [t, c] = STATUS[s] || [s, 'gray']; return <span className={'badge ' + c}>{t}</span> }
export const Stat = ({ label, value, hint }) => <div className="card stat"><span className="muted">{label}</span><b>{value}</b>{hint && <small className="muted">{hint}</small>}</div>
export const Err = ({ children }) => children ? <p className="err" role="alert">{children}</p> : null
export const Loading = ({ s }) => s.loading && !s.data ? <div className="skel" /> : s.error ? <Err>{s.error}</Err> : null

export function Page({ title, actions, children }) {
  return <section className="page"><div className="row between wrapr"><h1>{title}</h1><div className="row">{actions}</div></div>{children}</section>
}

export function Modal({ title, onClose, children }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal card" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between"><h2>{title}</h2><button className="btn alt sm" onClick={onClose} aria-label="إغلاق">✕</button></div>
        {children}
      </div>
    </div>
  )
}

export const Field = ({ label, children }) => <label className="field"><span>{label}</span>{children}</label>

/** Generic form modal. fields: [{k,label,type,options,required,ltr}] ; onSubmit(values) may throw. */
export function FormModal({ title, fields, initial = {}, submit = 'حفظ', onSubmit, onClose }) {
  const [v, setV] = useState(() => Object.fromEntries(fields.map(f => [f.k, initial[f.k] ?? (f.type === 'checkbox' ? false : '')])))
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  async function go(e) {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await onSubmit(v); onClose() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={go}>
        {fields.map(f => (
          <Field key={f.k} label={f.label}>
            {f.type === 'select' ? <select className="in" required={f.required} value={v[f.k]} onChange={e => setV({ ...v, [f.k]: e.target.value })}>
              {!f.required && <option value="">—</option>}{f.options.map(([val, lab]) => <option key={val} value={val}>{lab}</option>)}</select>
              : f.type === 'textarea' ? <textarea className="in" rows="3" required={f.required} value={v[f.k]} onChange={e => setV({ ...v, [f.k]: e.target.value })} />
              : f.type === 'checkbox' ? <input type="checkbox" checked={v[f.k]} onChange={e => setV({ ...v, [f.k]: e.target.checked })} />
              : <input className="in" type={f.type || 'text'} required={f.required} dir={f.ltr ? 'ltr' : undefined} min={f.min} step={f.step} value={v[f.k]} onChange={e => setV({ ...v, [f.k]: e.target.value })} />}
          </Field>
        ))}
        <Err>{err}</Err>
        <button className="btn" disabled={busy}>{busy ? 'جاري الحفظ…' : submit}</button>
      </form>
    </Modal>
  )
}

export function Table({ cols, rows, empty = 'مفيش بيانات' }) {
  if (!rows?.length) return <p className="muted">{empty}</p>
  return (
    <div className="tablewrap"><table><thead><tr>{cols.map(c => <th key={c.h}>{c.h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={r.id ?? i}>{cols.map(c => <td key={c.h} data-label={c.h}>{c.r(r)}</td>)}</tr>)}</tbody></table></div>
  )
}

export function useAction() {
  const [err, setErr] = useState('')
  return [err, async fn => { setErr(''); try { await fn() } catch (e) { setErr(e.message) } }]
}
