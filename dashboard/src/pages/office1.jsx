import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, useGet, download } from '../api.js'
import { Badge, Err, FormModal, Loading, Modal, Page, Stat, Table, DOC_KINDS, d, dt, egp, useAction } from '../ui.jsx'

export function Overview({ user }) {
  const s = useGet('/office/overview')
  const o = s.data
  return (
    <Page title={`أهلًا ${user.name}`}>
      <Loading s={s} />
      {o && <>
        <div className="grid">
          <Stat label="مواعيد النهاردة" value={o.today_appointments} />
          <Stat label="قضايا جارية" value={o.open_cases} />
          <Stat label="العملاء" value={o.clients} />
          <Stat label="إيراد الشهر" value={egp(o.month_revenue)} />
        </div>
        <div className="grid2">
          <div className="card stack"><h2>المواعيد القادمة</h2>
            <Table empty="مفيش مواعيد قادمة" rows={o.upcoming} cols={[{ h: 'العميل', r: r => r.client_name }, { h: 'الوقت', r: r => dt(r.starts_at) }, { h: 'النوع', r: r => (r.kind === 'online' ? 'أونلاين' : 'مكتب') }]} /></div>
          <div className="card stack"><h2>الخطوات القادمة في القضايا</h2>
            <Table empty="مفيش خطوات مجدولة" rows={o.next_steps} cols={[{ h: 'القضية', r: r => <Link to={`/office/cases/${r.id}`}>{r.title}</Link> }, { h: 'الخطوة', r: r => r.next_step || '—' }, { h: 'التاريخ', r: r => d(r.next_step_date) }]} /></div>
        </div>
      </>}
    </Page>
  )
}

export function Appointments({ user }) {
  const [f, setF] = useState({ status: '', from: new Date().toLocaleDateString('sv-SE'), to: '' })
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  const s = useGet('/office/appointments?' + qs)
  const clients = useGet('/office/clients'), lawyers = useGet('/office/lawyers')
  const [add, setAdd] = useState(false), [err, run] = useAction()
  const set = (id, status) => run(async () => { await api('/office/appointments/' + id, { method: 'PATCH', body: { status } }); s.reload() })
  const zoom = id => run(async () => { await api(`/office/appointments/${id}/zoom`, { method: 'POST' }); s.reload() })
  const groups = useMemo(() => { const g = {}; (s.data || []).forEach(a => (g[a.starts_at.slice(0, 10)] ||= []).push(a)); return Object.entries(g) }, [s.data])
  return (
    <Page title="المواعيد" actions={<button className="btn" onClick={() => setAdd(true)}>+ موعد جديد</button>}>
      <div className="card row wrapr">
        <label className="field">من<input className="in" type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></label>
        <label className="field">إلى<input className="in" type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></label>
        <label className="field">الحالة<select className="in" value={f.status} onChange={e => setF({ ...f, status: e.target.value })}>
          <option value="">الكل</option><option value="confirmed">مؤكد</option><option value="completed">تمت</option><option value="cancelled">ملغي</option><option value="no_show">لم يحضر</option></select></label>
      </div>
      <Err>{err}</Err><Loading s={s} />
      {s.data?.length === 0 && <p className="muted">مفيش مواعيد في الفترة دي</p>}
      {groups.map(([day, list]) => (
        <div key={day}><div className="day">{new Date(day + 'T00:00:00').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <Table rows={list} cols={[
            { h: 'الساعة', r: a => a.starts_at.slice(11, 16) }, { h: 'العميل', r: a => <>{a.client_id ? <Link to={`/office/clients/${a.client_id}`}>{a.client_name}</Link> : a.client_name}<br /><small className="muted" dir="ltr">{a.client_phone}</small></> },
            { h: 'المحامي', r: a => a.lawyer_name }, { h: 'النوع', r: a => (a.kind === 'online' ? 'أونلاين' : 'مكتب') }, { h: 'السعر', r: a => egp(a.price) }, { h: 'الحالة', r: a => <Badge s={a.status} /> },
            { h: 'إجراءات', r: a => <div className="row wrapr">
              {a.kind === 'online' && a.status === 'confirmed' && (a.zoom_url ? <a className="btn sm" href={a.zoom_url} target="_blank" rel="noopener noreferrer">Zoom</a> : <button className="btn sm alt" onClick={() => zoom(a.id)}>إنشاء Zoom</button>)}
              {a.status === 'confirmed' && <><button className="btn sm alt" onClick={() => set(a.id, 'completed')}>تمت</button><button className="btn sm alt" onClick={() => set(a.id, 'no_show')}>لم يحضر</button><button className="btn sm danger" onClick={() => confirm('إلغاء الموعد؟') && set(a.id, 'cancelled')}>إلغاء</button></>}</div> },
          ]} /></div>
      ))}
      {add && clients.data && lawyers.data && <NewAppointment user={user} clients={clients.data} lawyers={lawyers.data} onClose={() => setAdd(false)} onDone={s.reload} />}
    </Page>
  )
}

function NewAppointment({ user, clients, lawyers, onClose, onDone }) {
  const [v, setV] = useState({ lawyer_id: user.role === 'lawyer' || lawyers.length === 1 ? lawyers.find(l => l.id === user.id)?.id ?? lawyers[0]?.id : '', client_id: '', date: '', slot: '', kind: 'office', price: 0 })
  const slots = useGet(v.lawyer_id && v.date ? `/office/lawyers/${v.lawyer_id}/slots?date=${v.date}` : null)
  const [err, setErr] = useState('')
  async function go(e) {
    e.preventDefault(); setErr('')
    try { await api('/office/appointments', { method: 'POST', body: { lawyer_id: v.lawyer_id, client_id: v.client_id, starts_at: v.slot, kind: v.kind, price: v.price } }); onDone(); onClose() } catch (x) { setErr(x.message) }
  }
  return (
    <Modal title="موعد جديد" onClose={onClose}>
      <form className="stack" onSubmit={go}>
        <select className="in" required aria-label="العميل" value={v.client_id} onChange={e => setV({ ...v, client_id: e.target.value })}><option value="">اختار العميل</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="in" required aria-label="المحامي" value={v.lawyer_id} onChange={e => setV({ ...v, lawyer_id: e.target.value, slot: '' })}><option value="">اختار المحامي</option>{lawyers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <select className="in" aria-label="النوع" value={v.kind} onChange={e => setV({ ...v, kind: e.target.value })}><option value="office">في المكتب</option><option value="online">أونلاين</option></select>
        <input className="in" type="date" required aria-label="اليوم" value={v.date} min={new Date().toLocaleDateString('sv-SE')} onChange={e => setV({ ...v, date: e.target.value, slot: '' })} />
        <div className="row wrapr" aria-live="polite">{slots.data?.map(t => <button type="button" key={t} className={'btn alt sm' + (v.slot === t ? ' sel' : '')} onClick={() => setV({ ...v, slot: t })}>{t.slice(11, 16)}</button>)}
          {slots.data?.length === 0 && <span className="muted">مفيش مواعيد متاحة في اليوم ده</span>}</div>
        <input className="in" type="number" min="0" aria-label="السعر" placeholder="السعر (ج.م)" value={v.price} onChange={e => setV({ ...v, price: e.target.value })} />
        <Err>{err}</Err><button className="btn" disabled={!v.slot}>حفظ الموعد</button>
      </form>
    </Modal>
  )
}

export function Clients() {
  const [q, setQ] = useState(''), s = useGet('/office/clients?q=' + encodeURIComponent(q)), [add, setAdd] = useState(false)
  return (
    <Page title="العملاء" actions={<button className="btn" onClick={() => setAdd(true)}>+ عميل جديد</button>}>
      <input className="in" aria-label="بحث" placeholder="ابحث بالاسم أو الموبايل" value={q} onChange={e => setQ(e.target.value)} />
      <Loading s={s} />
      {s.data && <Table rows={s.data} cols={[{ h: 'الاسم', r: c => <Link to={`/office/clients/${c.id}`}>{c.name}</Link> }, { h: 'الموبايل', r: c => <span dir="ltr">{c.phone || '—'}</span> }, { h: 'البريد', r: c => c.email || '—' }, { h: 'القضايا', r: c => c.cases_count }]} />}
      {add && <FormModal title="عميل جديد" onClose={() => setAdd(false)} onSubmit={v => api('/office/clients', { method: 'POST', body: v }).then(s.reload)}
        fields={[{ k: 'name', label: 'الاسم', required: true }, { k: 'phone', label: 'الموبايل', ltr: true }, { k: 'email', label: 'البريد الإلكتروني', type: 'email', ltr: true }]} />}
    </Page>
  )
}

export function ClientDetail({ user }) {
  const { id } = useParams(), s = useGet('/office/clients/' + id), c = s.data
  const [tab, setTab] = useState('cases'), [modal, setModal] = useState(''), [err, run] = useAction(), [note, setNote] = useState('')
  const lawyers = useGet('/office/lawyers')
  const addNote = e => { e.preventDefault(); run(async () => { await api('/office/notes', { method: 'POST', body: { client_id: Number(id), body: note } }); setNote(''); s.reload() }) }
  return (
    <Page title={c?.name || '…'} actions={<><button className="btn alt" onClick={() => setModal('edit')}>تعديل</button><button className="btn" onClick={() => setModal('case')}>+ قضية</button></>}>
      <Loading s={s} /><Err>{err}</Err>
      {c && <>
        <div className="card row between wrapr"><div><p dir="ltr" style={{ textAlign: 'start' }}>{c.phone || '—'}</p><p className="muted">{c.email}</p></div>
          <div className="row wrapr"><Stat label="الأتعاب" value={egp(c.account.fees)} /><Stat label="المدفوع" value={egp(c.account.paid)} /><Stat label="المتبقي" value={egp(c.account.remaining)} /></div></div>
        <div className="tabs" role="tablist">{[['cases', 'القضايا'], ['docs', 'المستندات'], ['notes', 'الملاحظات'], ['pay', 'المدفوعات']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        {tab === 'cases' && <Table empty="مفيش قضايا" rows={c.cases} cols={[{ h: 'القضية', r: k => <Link to={`/office/cases/${k.id}`}>{k.title}</Link> }, { h: 'الحالة', r: k => <Badge s={k.status} /> }, { h: 'الخطوة القادمة', r: k => k.next_step ? `${k.next_step} (${d(k.next_step_date)})` : '—' }, { h: 'الأتعاب', r: k => egp(k.fee_total) }]} />}
        {tab === 'docs' && <div className="stack"><div><button className="btn" onClick={() => setModal('doc')}>+ رفع مستند</button></div>
          <Table empty="مفيش مستندات" rows={c.documents} cols={[{ h: 'العنوان', r: x => x.title }, { h: 'النوع', r: x => DOC_KINDS[x.kind] }, { h: 'التاريخ', r: x => d(x.created_at) }, { h: 'الحجم', r: x => (x.size / 1024).toFixed(0) + ' KB' },
            { h: '', r: x => <div className="row"><button className="btn sm alt" onClick={() => run(() => download(x.id, x.original_name))}>تحميل</button>
              {user.role !== 'agent' && <button className="btn sm danger" onClick={() => confirm('حذف المستند؟') && run(async () => { await api('/office/documents/' + x.id, { method: 'DELETE' }); s.reload() })}>حذف</button>}</div> }]} /></div>}
        {tab === 'notes' && <div className="stack"><form className="row" onSubmit={addNote}><input className="in" required aria-label="ملاحظة" placeholder="اكتب ملاحظة…" value={note} onChange={e => setNote(e.target.value)} /><button className="btn">إضافة</button></form>
          {c.notes.length === 0 && <p className="muted">مفيش ملاحظات</p>}
          {c.notes.map(n => <div key={n.id} className="card row between"><div><p>{n.body}</p><small className="muted">{n.author} · {dt(n.created_at)}</small></div>
            {(n.author_id === user.id || user.role === 'owner') && <button className="btn sm danger" onClick={() => run(async () => { await api('/office/notes/' + n.id, { method: 'DELETE' }); s.reload() })}>حذف</button>}</div>)}</div>}
        {tab === 'pay' && <div className="stack"><div><button className="btn" onClick={() => setModal('pay')}>+ تسجيل دفعة</button></div>
          <Table empty="مفيش مدفوعات" rows={c.payments} cols={[{ h: 'التاريخ', r: p => d(p.created_at) }, { h: 'النوع', r: p => (p.kind === 'consultation' ? 'استشارة' : 'أتعاب قضية') }, { h: 'المبلغ', r: p => egp(p.amount) }, { h: 'الطريقة', r: p => p.method }, { h: 'الحالة', r: p => <Badge s={p.status} /> }]} /></div>}
      </>}
      {modal === 'edit' && c && <FormModal title="تعديل العميل" initial={c} onClose={() => setModal('')} onSubmit={v => api('/office/clients/' + id, { method: 'PATCH', body: { name: v.name, phone: v.phone, email: v.email } }).then(s.reload)}
        fields={[{ k: 'name', label: 'الاسم', required: true }, { k: 'phone', label: 'الموبايل', ltr: true }, { k: 'email', label: 'البريد', type: 'email', ltr: true }]} />}
      {modal === 'case' && lawyers.data && <FormModal title="قضية جديدة" onClose={() => setModal('')} initial={{ lawyer_id: lawyers.data.find(l => l.id === user.id)?.id ?? lawyers.data[0]?.id }}
        onSubmit={v => api('/office/cases', { method: 'POST', body: { ...v, client_id: Number(id), next_step_date: v.next_step_date || null } }).then(s.reload)}
        fields={[{ k: 'title', label: 'عنوان القضية', required: true }, { k: 'case_number', label: 'رقم القضية' }, { k: 'court', label: 'المحكمة' }, { k: 'type', label: 'النوع' }, { k: 'lawyer_id', label: 'المحامي', type: 'select', required: true, options: lawyers.data.map(l => [l.id, l.name]) },
          { k: 'fee_total', label: 'الأتعاب الكلية (ج.م)', type: 'number', min: 0 }, { k: 'next_step', label: 'الخطوة القادمة' }, { k: 'next_step_date', label: 'تاريخها', type: 'date' }]} />}
      {modal === 'pay' && c && <FormModal title="تسجيل دفعة" onClose={() => setModal('')} initial={{ method: 'cash' }} onSubmit={v => api('/office/payments', { method: 'POST', body: { client_id: Number(id), amount: v.amount, method: v.method, case_id: v.case_id || undefined } }).then(s.reload)}
        fields={[{ k: 'amount', label: 'المبلغ (ج.م)', type: 'number', min: 1, required: true }, { k: 'method', label: 'الطريقة', type: 'select', required: true, options: [['cash', 'كاش'], ['transfer', 'تحويل'], ['card', 'كارت']] },
          { k: 'case_id', label: 'القضية (اختياري)', type: 'select', options: c.cases.map(k => [k.id, k.title]) }]} />}
      {modal === 'doc' && c && <UploadDoc id={id} cases={c.cases} onClose={() => setModal('')} onDone={s.reload} />}
    </Page>
  )
}

function UploadDoc({ id, cases, onClose, onDone }) {
  const [v, setV] = useState({ kind: 'other', title: '', case_id: '' }), [file, setFile] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  async function go(e) {
    e.preventDefault(); setErr('')
    if (file.size > 10 * 1024 * 1024) return setErr('الملف أكبر من 10 ميجا')
    const form = new FormData(); form.append('kind', v.kind); if (v.title) form.append('title', v.title); if (v.case_id) form.append('case_id', v.case_id); form.append('file', file)
    setBusy(true)
    try { await api(`/office/clients/${id}/documents`, { method: 'POST', form }); onDone(); onClose() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Modal title="رفع مستند" onClose={onClose}>
      <form className="stack" onSubmit={go}>
        <input className="in" type="file" required aria-label="الملف" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" onChange={e => setFile(e.target.files[0])} />
        <select className="in" aria-label="النوع" value={v.kind} onChange={e => setV({ ...v, kind: e.target.value })}>{Object.entries(DOC_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input className="in" aria-label="العنوان" placeholder="العنوان (اختياري)" value={v.title} onChange={e => setV({ ...v, title: e.target.value })} />
        <select className="in" aria-label="القضية" value={v.case_id} onChange={e => setV({ ...v, case_id: e.target.value })}><option value="">بدون ربط بقضية</option>{cases.map(k => <option key={k.id} value={k.id}>{k.title}</option>)}</select>
        <Err>{err}</Err><button className="btn" disabled={busy || !file}>{busy ? 'جاري الرفع…' : 'رفع'}</button>
      </form>
    </Modal>
  )
}
