import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, useGet, download } from '../api.js'
import { Badge, CASE_STATUSES, DAYS, DOC_KINDS, Err, Field, FormModal, Loading, Page, Stat, Table, STATUS, d, egp, ROLES, useAction } from '../ui.jsx'

export function Cases({ user }) {
  const [st, setSt] = useState(''), s = useGet('/office/cases' + (st ? '?status=' + st : ''))
  return (
    <Page title="القضايا" actions={<Link className="btn alt" to="/office/clients">+ قضية جديدة (من صفحة العميل)</Link>}>
      <div className="tabs">{[['', 'الكل'], ...CASE_STATUSES.map(k => [k, STATUS[k][0]])].map(([k, l]) => <button key={k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}</div>
      <Loading s={s} />
      {s.data && <Table rows={s.data} cols={[{ h: 'القضية', r: c => <Link to={`/office/cases/${c.id}`}>{c.title}</Link> }, { h: 'العميل', r: c => c.client_name }, { h: 'المحامي', r: c => c.lawyer_name }, { h: 'المحكمة', r: c => c.court || '—' },
        { h: 'الحالة', r: c => <Badge s={c.status} /> }, { h: 'الخطوة القادمة', r: c => c.next_step ? `${c.next_step} (${d(c.next_step_date)})` : '—' }]} />}
    </Page>
  )
}

const EVENT_KINDS = { session: 'جلسة', update: 'تحديث', filing: 'إيداع مستندات', judgment: 'حكم' }

export function CaseDetail({ user }) {
  const { id } = useParams(), s = useGet('/office/cases/' + id), c = s.data
  const [modal, setModal] = useState(''), [err, run] = useAction(), [note, setNote] = useState('')
  const lawyers = useGet('/office/lawyers')
  const patch = body => api('/office/cases/' + id, { method: 'PATCH', body }).then(s.reload)
  return (
    <Page title={c?.title || '…'} actions={<button className="btn alt" onClick={() => setModal('edit')}>تعديل البيانات</button>}>
      <Loading s={s} /><Err>{err}</Err>
      {c && <>
        <div className="card stack">
          <div className="row between wrapr"><div><p>العميل: <Link to={`/office/clients/${c.client.id}`}>{c.client.name}</Link></p><p className="muted">{[c.case_number, c.court, c.type].filter(Boolean).join(' · ') || '—'}</p></div>
            <select className="in" style={{ width: 'auto' }} aria-label="حالة القضية" value={c.status} onChange={e => run(() => patch({ status: e.target.value }))}>{CASE_STATUSES.map(k => <option key={k} value={k}>{STATUS[k][0]}</option>)}</select></div>
          <div className="row wrapr"><Stat label="الأتعاب" value={egp(c.fee_total)} /><Stat label="المدفوع" value={egp(c.paid)} /><Stat label="المتبقي" value={egp(Math.max(c.fee_total - c.paid, 0))} />
            <div className="card stat"><span className="muted">الخطوة القادمة</span><b style={{ fontSize: 16 }}>{c.next_step || '—'}</b><small className="muted">{d(c.next_step_date)}</small><button className="btn sm alt" onClick={() => setModal('step')}>تحديث</button></div></div>
        </div>
        <div className="grid2">
          <div className="card stack"><div className="row between"><h2>سجل القضية</h2><button className="btn sm" onClick={() => setModal('event')}>+ إضافة</button></div>
            {c.events.length === 0 && <p className="muted">لسه مفيش تحديثات</p>}
            <div className="timeline">{c.events.map(e => <div key={e.id}><b>{EVENT_KINDS[e.kind]}</b> <span className="muted">· {d(e.event_date)} · {e.author}</span><p>{e.body}</p></div>)}</div></div>
          <div className="stack">
            <div className="card stack"><h2>ملاحظات</h2>
              <form className="row" onSubmit={e => { e.preventDefault(); run(async () => { await api('/office/notes', { method: 'POST', body: { case_id: Number(id), body: note } }); setNote(''); s.reload() }) }}>
                <input className="in" required aria-label="ملاحظة" placeholder="اكتب ملاحظة…" value={note} onChange={e => setNote(e.target.value)} /><button className="btn">إضافة</button></form>
              {c.notes.map(n => <div key={n.id}><p>{n.body}</p><small className="muted">{n.author} · {d(n.created_at)}</small></div>)}</div>
            <div className="card stack"><h2>مستندات القضية</h2>
              {c.documents.length === 0 && <p className="muted">ارفع المستندات من صفحة العميل واربطها بالقضية</p>}
              {c.documents.map(x => <div key={x.id} className="row between"><span>{x.title} <small className="muted">({DOC_KINDS[x.kind]})</small></span><button className="btn sm alt" onClick={() => run(() => download(x.id, x.original_name))}>تحميل</button></div>)}</div>
          </div>
        </div>
      </>}
      {modal === 'event' && <FormModal title="تحديث جديد" onClose={() => setModal('')} initial={{ kind: 'session', event_date: new Date().toLocaleDateString('sv-SE') }} onSubmit={v => api(`/office/cases/${id}/events`, { method: 'POST', body: v }).then(s.reload)}
        fields={[{ k: 'kind', label: 'النوع', type: 'select', required: true, options: Object.entries(EVENT_KINDS) }, { k: 'event_date', label: 'التاريخ', type: 'date', required: true }, { k: 'body', label: 'التفاصيل', type: 'textarea', required: true }]} />}
      {modal === 'step' && c && <FormModal title="الخطوة القادمة" onClose={() => setModal('')} initial={c} onSubmit={v => patch({ next_step: v.next_step, next_step_date: v.next_step_date || null })}
        fields={[{ k: 'next_step', label: 'الخطوة', required: true }, { k: 'next_step_date', label: 'التاريخ', type: 'date' }]} />}
      {modal === 'edit' && c && lawyers.data && <FormModal title="تعديل القضية" onClose={() => setModal('')} initial={c} onSubmit={v => patch({ title: v.title, case_number: v.case_number, court: v.court, type: v.type, fee_total: Number(v.fee_total), lawyer_id: Number(v.lawyer_id) })}
        fields={[{ k: 'title', label: 'العنوان', required: true }, { k: 'case_number', label: 'رقم القضية' }, { k: 'court', label: 'المحكمة' }, { k: 'type', label: 'النوع' }, { k: 'fee_total', label: 'الأتعاب الكلية', type: 'number', min: 0 },
          ...(user.role === 'lawyer' ? [] : [{ k: 'lawyer_id', label: 'المحامي', type: 'select', required: true, options: lawyers.data.map(l => [l.id, l.name]) }])]} />}
    </Page>
  )
}

export function Accounts() {
  const s = useGet('/office/accounts'), t = s.data?.totals
  return (
    <Page title="الحسابات">
      <Loading s={s} />
      {t && <div className="grid"><Stat label="إجمالي الأتعاب" value={egp(t.fees)} /><Stat label="المحصّل" value={egp(t.paid)} /><Stat label="المتبقي" value={egp(t.remaining)} /></div>}
      {s.data && <Table empty="مفيش أتعاب مسجلة لسه" rows={s.data.clients} cols={[{ h: 'العميل', r: c => <Link to={`/office/clients/${c.id}`}>{c.name}</Link> }, { h: 'الأتعاب', r: c => egp(c.fees) }, { h: 'المدفوع', r: c => egp(c.paid) }, { h: 'المتبقي', r: c => <b className={c.remaining ? 'err' : 'ok'}>{egp(c.remaining)}</b> }]} />}
    </Page>
  )
}

export function Team() {
  const s = useGet('/office/team'), [add, setAdd] = useState(false), [err, run] = useAction()
  const toggle = u => run(async () => { await api('/office/team/' + u.id, { method: 'PATCH', body: { active: !u.active } }); s.reload() })
  const reset = u => { const p = prompt('كلمة مرور جديدة (8 حروف على الأقل)'); if (p) run(() => api('/office/team/' + u.id, { method: 'PATCH', body: { password: p } })) }
  return (
    <Page title="فريق المكتب" actions={<button className="btn" onClick={() => setAdd(true)}>+ إضافة عضو</button>}>
      <Err>{err}</Err><Loading s={s} />
      {s.data && <Table rows={s.data} cols={[{ h: 'الاسم', r: u => u.name }, { h: 'البريد', r: u => <span dir="ltr">{u.email}</span> }, { h: 'الدور', r: u => ROLES[u.role] }, { h: 'التخصص', r: u => u.specialty || '—' },
        { h: 'الحالة', r: u => <Badge s={u.active ? 'active' : 'suspended'} /> },
        { h: '', r: u => u.role === 'owner' ? null : <div className="row"><button className="btn sm alt" onClick={() => toggle(u)}>{u.active ? 'إيقاف' : 'تفعيل'}</button><button className="btn sm alt" onClick={() => reset(u)}>كلمة مرور</button></div> }]} />}
      {add && <FormModal title="عضو جديد" onClose={() => setAdd(false)} initial={{ role: 'lawyer' }} onSubmit={v => api('/office/team', { method: 'POST', body: v }).then(s.reload)}
        fields={[{ k: 'name', label: 'الاسم', required: true }, { k: 'email', label: 'البريد الإلكتروني', type: 'email', ltr: true, required: true }, { k: 'password', label: 'كلمة المرور (8+ حروف)', type: 'password', ltr: true, required: true },
          { k: 'role', label: 'الدور', type: 'select', required: true, options: [['lawyer', 'محامي (له حساب وملف عام)'], ['agent', 'وكيل / سكرتارية']] }, { k: 'phone', label: 'الموبايل', ltr: true }, { k: 'specialty', label: 'التخصص (للمحامي)' }, { k: 'city', label: 'المدينة (للمحامي)' }]} />}
    </Page>
  )
}

const SPECIALTIES = ['جنائي', 'مدني', 'أحوال شخصية', 'شركات', 'عقارات']

export function Settings() {
  const s = useGet('/office/profile'), [p, setP] = useState(null), [msg, setMsg] = useState(''), [err, setErr] = useState('')
  useEffect(() => { if (s.data) setP(s.data) }, [s.data])
  const [pw, setPw] = useState({ current: '', next: '' }), [pwMsg, setPwMsg] = useState('')
  if (!p) return <Page title="ملفي والمواعيد"><Loading s={s} /></Page>
  const set = k => e => setP({ ...p, [k]: e.target.value })
  const setDay = (wd, patch) => setP({ ...p, availability: p.availability.map(a => (a.weekday === wd ? { ...a, ...patch } : a)) })
  const toggleDay = wd => setP({ ...p, availability: p.availability.some(a => a.weekday === wd) ? p.availability.filter(a => a.weekday !== wd) : [...p.availability, { weekday: wd, start: '10:00', end: '16:00' }] })
  async function save(e) {
    e.preventDefault(); setMsg(''); setErr('')
    try { await api('/office/profile', { method: 'PUT', body: { ...p, price_office: Number(p.price_office), price_online: Number(p.price_online), slot_minutes: Number(p.slot_minutes), is_public: !!p.is_public } }); setMsg('تم الحفظ ✓') } catch (x) { setErr(x.message) }
  }
  async function changePw(e) {
    e.preventDefault(); setPwMsg('')
    try { await api('/auth/password', { method: 'POST', body: pw }); setPwMsg('تم تغيير كلمة المرور ✓'); setPw({ current: '', next: '' }) } catch (x) { setPwMsg(x.message) }
  }
  return (
    <Page title="ملفي والمواعيد">
      <form className="card stack" onSubmit={save}>
        <h2>الملف العام</h2>
        <div className="grid2">
          <Field label="التخصص"><select className="in" value={p.specialty} onChange={set('specialty')}><option value="">—</option>{SPECIALTIES.map(x => <option key={x}>{x}</option>)}</select></Field>
          <Field label="المدينة"><input className="in" value={p.city} onChange={set('city')} /></Field>
          <Field label="سعر الاستشارة في المكتب (ج.م)"><input className="in" type="number" min="0" value={p.price_office} onChange={set('price_office')} /></Field>
          <Field label="سعر الاستشارة أونلاين (ج.م)"><input className="in" type="number" min="0" value={p.price_online} onChange={set('price_online')} /></Field>
        </div>
        <Field label="عنوان المكتب"><input className="in" value={p.address} onChange={set('address')} /></Field>
        <Field label="نبذة"><textarea className="in" rows="3" value={p.bio} onChange={set('bio')} /></Field>
        <label className="row"><input type="checkbox" checked={!!p.is_public} onChange={e => setP({ ...p, is_public: e.target.checked })} /> ظاهر في الموقع العام ويستقبل حجوزات</label>
        <h2>ساعات العمل</h2>
        <Field label="مدة كل موعد (دقيقة)"><select className="in" style={{ width: 120 }} value={p.slot_minutes} onChange={set('slot_minutes')}>{[15, 30, 45, 60].map(m => <option key={m}>{m}</option>)}</select></Field>
        {DAYS.map((name, wd) => { const a = p.availability.find(x => x.weekday === wd); return (
          <div key={wd} className="row wrapr"><label className="row" style={{ width: 120 }}><input type="checkbox" checked={!!a} onChange={() => toggleDay(wd)} /> {name}</label>
            {a && <><input className="in" style={{ width: 120 }} type="time" aria-label={`من - ${name}`} value={a.start} onChange={e => setDay(wd, { start: e.target.value })} /><span>إلى</span><input className="in" style={{ width: 120 }} type="time" aria-label={`إلى - ${name}`} value={a.end} onChange={e => setDay(wd, { end: e.target.value })} /></>}</div>) })}
        <Err>{err}</Err>{msg && <p className="ok" role="status">{msg}</p>}
        <div><button className="btn">حفظ</button></div>
      </form>
      <form className="card stack" onSubmit={changePw} style={{ maxWidth: 420 }}>
        <h2>تغيير كلمة المرور</h2>
        <input className="in" type="password" required autoComplete="current-password" placeholder="الحالية" aria-label="كلمة المرور الحالية" dir="ltr" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} />
        <input className="in" type="password" required minLength={8} autoComplete="new-password" placeholder="الجديدة (8+ حروف)" aria-label="كلمة المرور الجديدة" dir="ltr" value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} />
        {pwMsg && <p role="status" className="muted">{pwMsg}</p>}<div><button className="btn">تغيير</button></div>
      </form>
    </Page>
  )
}
