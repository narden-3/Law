import { useState } from 'react'
import { api, useGet } from '../api.js'
import { Badge, Err, FormModal, Loading, Page, Stat, Table, d, egp, useAction } from '../ui.jsx'

export function AdminOverview() {
  const s = useGet('/admin/overview'), o = s.data
  return (
    <Page title="نظرة عامة على المنصة">
      <Loading s={s} />
      {o && <div className="grid">
        <Stat label="المكاتب" value={o.offices} hint={`${o.active_offices} نشط`} /><Stat label="المحامون النشطون" value={o.lawyers} /><Stat label="حجوزات الشهر" value={o.bookings_month} />
        <Stat label="عمولات الشهر" value={egp(o.commissions_month)} /><Stat label="اشتراكات الشهر" value={egp(o.subscriptions_month)} /><Stat label="شكاوى مفتوحة" value={o.open_complaints} /><Stat label="متوسط التقييم" value={o.avg_rating || '—'} />
      </div>}
    </Page>
  )
}

export function Offices() {
  const s = useGet('/admin/offices'), [modal, setModal] = useState(null), [err, run] = useAction()
  const patch = (id, body) => run(async () => { await api('/admin/offices/' + id, { method: 'PATCH', body }); s.reload() })
  return (
    <Page title="المكاتب" actions={<button className="btn" onClick={() => setModal({ t: 'new' })}>+ مكتب جديد</button>}>
      <Err>{err}</Err><Loading s={s} />
      {s.data && <Table rows={s.data} cols={[
        { h: 'المكتب', r: o => <>{o.name}<br /><small className="muted" dir="ltr">{o.slug}.kanon.com</small></> }, { h: 'المالك', r: o => <span dir="ltr">{o.owner_email}</span> }, { h: 'المحامون', r: o => o.lawyers }, { h: 'الحجوزات', r: o => o.bookings },
        { h: 'الباقة / العمولة', r: o => `${o.plan === 'pro' ? 'احترافية' : 'أساسية'} · ${o.commission_rate}%` }, { h: 'الاشتراك حتى', r: o => d(o.subscription_until) }, { h: 'الحالة', r: o => <Badge s={o.status} /> },
        { h: '', r: o => <div className="row wrapr">
          <button className="btn sm alt" onClick={() => patch(o.id, { status: o.status === 'active' ? 'suspended' : 'active' })}>{o.status === 'active' ? 'إيقاف' : 'تفعيل'}</button>
          <button className="btn sm alt" onClick={() => setModal({ t: 'plan', o })}>الباقة والعمولة</button><button className="btn sm" onClick={() => setModal({ t: 'sub', o })}>تسجيل اشتراك</button></div> }]} />}
      {modal?.t === 'new' && <FormModal title="مكتب جديد" onClose={() => setModal(null)} initial={{ plan: 'basic', commission_rate: 10 }}
        onSubmit={v => api('/admin/offices', { method: 'POST', body: { name: v.name, slug: v.slug, plan: v.plan, commission_rate: Number(v.commission_rate), owner: { name: v.owner_name, email: v.email, password: v.password, specialty: v.specialty, city: v.city } } }).then(s.reload)}
        fields={[{ k: 'name', label: 'اسم المكتب', required: true }, { k: 'slug', label: 'الـ sub-domain (إنجليزي)', ltr: true, required: true }, { k: 'plan', label: 'الباقة', type: 'select', required: true, options: [['basic', 'أساسية'], ['pro', 'احترافية']] }, { k: 'commission_rate', label: 'عمولة المنصة %', type: 'number', min: 0, step: '0.5', required: true },
          { k: 'owner_name', label: 'اسم صاحب المكتب', required: true }, { k: 'email', label: 'بريد صاحب المكتب', type: 'email', ltr: true, required: true }, { k: 'password', label: 'كلمة مرور مؤقتة (8+)', type: 'password', ltr: true, required: true }, { k: 'specialty', label: 'التخصص' }, { k: 'city', label: 'المدينة' }]} />}
      {modal?.t === 'plan' && <FormModal title={'الباقة والعمولة — ' + modal.o.name} onClose={() => setModal(null)} initial={modal.o} onSubmit={v => api('/admin/offices/' + modal.o.id, { method: 'PATCH', body: { plan: v.plan, commission_rate: Number(v.commission_rate) } }).then(s.reload)}
        fields={[{ k: 'plan', label: 'الباقة', type: 'select', required: true, options: [['basic', 'أساسية'], ['pro', 'احترافية']] }, { k: 'commission_rate', label: 'عمولة المنصة %', type: 'number', min: 0, step: '0.5', required: true }]} />}
      {modal?.t === 'sub' && <FormModal title={'تسجيل اشتراك — ' + modal.o.name} onClose={() => setModal(null)} initial={{ months: 1 }} submit="تسجيل ومد الاشتراك" onSubmit={v => api(`/admin/offices/${modal.o.id}/subscription`, { method: 'POST', body: { amount: v.amount, months: v.months } }).then(s.reload)}
        fields={[{ k: 'amount', label: 'المبلغ (ج.م)', type: 'number', min: 1, required: true }, { k: 'months', label: 'عدد الشهور', type: 'number', min: 1, required: true }]} />}
    </Page>
  )
}

export function Payments() {
  const [k, setK] = useState(''), s = useGet('/admin/payments' + (k ? '?kind=' + k : '')), t = s.data?.totals
  return (
    <Page title="الاشتراكات والعمولات">
      <div className="tabs">{[['', 'الكل'], ['consultation', 'حجوزات الاستشارات'], ['subscription', 'الاشتراكات']].map(([v, l]) => <button key={v} className={k === v ? 'on' : ''} onClick={() => setK(v)}>{l}</button>)}</div>
      <Loading s={s} />
      {t && <div className="grid"><Stat label="إجمالي المدفوعات" value={egp(t.gross)} /><Stat label="عمولات المنصة" value={egp(t.commissions)} /><Stat label="الاشتراكات" value={egp(t.subscriptions)} /></div>}
      {s.data && <Table rows={s.data.rows} cols={[{ h: 'التاريخ', r: p => d(p.created_at) }, { h: 'المكتب', r: p => p.office_name }, { h: 'النوع', r: p => (p.kind === 'subscription' ? 'اشتراك' : 'استشارة') }, { h: 'المبلغ', r: p => egp(p.amount) }, { h: 'العمولة', r: p => (p.kind === 'consultation' ? egp(p.commission) : '—') }, { h: 'الحالة', r: p => <Badge s={p.status} /> }]} />}
    </Page>
  )
}

export function Reviews() {
  const s = useGet('/admin/reviews'), [err, run] = useAction()
  return (
    <Page title="التقييمات">
      <Err>{err}</Err><Loading s={s} />
      {s.data && <Table empty="مفيش تقييمات" rows={s.data} cols={[{ h: 'المحامي', r: r => <>{r.lawyer_name}<br /><small className="muted">{r.office_name}</small></> }, { h: 'التقييم', r: r => <b className="gold">★ {r.rating}</b> }, { h: 'التعليق', r: r => <>{r.author}: {r.comment}</> }, { h: 'التاريخ', r: r => d(r.created_at) },
        { h: 'الحالة', r: r => <Badge s={r.hidden ? 'suspended' : 'active'} /> }, { h: '', r: r => <button className="btn sm alt" onClick={() => run(async () => { await api('/admin/reviews/' + r.id, { method: 'PATCH', body: { hidden: !r.hidden } }); s.reload() })}>{r.hidden ? 'إظهار' : 'إخفاء'}</button> }]} />}
    </Page>
  )
}

export function Complaints() {
  const s = useGet('/admin/complaints'), [m, setM] = useState(null)
  return (
    <Page title="الشكاوى">
      <Loading s={s} />
      {s.data && <Table empty="مفيش شكاوى" rows={s.data} cols={[{ h: 'التاريخ', r: c => d(c.created_at) }, { h: 'مقدّم الشكوى', r: c => <>{c.name}<br /><small className="muted" dir="ltr">{c.phone}</small></> }, { h: 'ضد', r: c => c.lawyer_name ? `${c.lawyer_name} (${c.office_name})` : '—' },
        { h: 'الشكوى', r: c => c.body }, { h: 'الحالة', r: c => <Badge s={c.status} /> }, { h: '', r: c => <button className="btn sm alt" onClick={() => setM(c)}>معالجة</button> }]} />}
      {m && <FormModal title="معالجة الشكوى" onClose={() => setM(null)} initial={m} onSubmit={v => api('/admin/complaints/' + m.id, { method: 'PATCH', body: { status: v.status, resolution: v.resolution } }).then(s.reload)}
        fields={[{ k: 'status', label: 'الحالة', type: 'select', required: true, options: [['open', 'مفتوحة'], ['in_review', 'قيد المراجعة'], ['resolved', 'تم الحل']] }, { k: 'resolution', label: 'ملاحظات / القرار', type: 'textarea' }]} />}
    </Page>
  )
}
