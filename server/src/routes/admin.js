import { Router } from 'express'
import { db, nowLocal } from '../db.js'
import { auth } from '../auth.js'
import { HttpError, own as _own, notFound, parse, z_ as z, patchSql } from '../util.js'
import { addStaff } from './office.js'

const r = Router()
r.use(auth('admin'))
const office = id => { const o = db.prepare('SELECT * FROM offices WHERE id=?').get(Number(id)); if (!o) throw notFound('المكتب غير موجود'); return o }
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, 'الـ sub-domain حروف إنجليزي وأرقام وشرطة فقط (3–40)')
  .refine(s => !['www', 'admin', 'api', 'app', 'mail'].includes(s), 'اسم محجوز')

r.get('/overview', (_req, res) => {
  const ym = nowLocal().slice(0, 7), n = sql => db.prepare(sql).get({ ym }).n
  res.json({
    offices: n(`SELECT COUNT(*) n FROM offices`), active_offices: n(`SELECT COUNT(*) n FROM offices WHERE status='active'`),
    lawyers: n(`SELECT COUNT(*) n FROM users WHERE role IN ('owner','lawyer') AND active=1`),
    bookings_month: n(`SELECT COUNT(*) n FROM appointments WHERE status IN ('confirmed','completed') AND starts_at LIKE @ym||'%'`),
    commissions_month: n(`SELECT COALESCE(SUM(commission),0) n FROM payments WHERE status='paid' AND kind='consultation' AND created_at LIKE @ym||'%'`),
    subscriptions_month: n(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE status='paid' AND kind='subscription' AND created_at LIKE @ym||'%'`),
    open_complaints: n(`SELECT COUNT(*) n FROM complaints WHERE status<>'resolved'`),
    avg_rating: n(`SELECT COALESCE(ROUND(AVG(rating),2),0) n FROM reviews WHERE hidden=0`),
  })
})

r.get('/offices', (_req, res) => res.json(db.prepare(`SELECT o.*, (SELECT COUNT(*) FROM users u WHERE u.office_id=o.id AND u.role IN ('owner','lawyer')) AS lawyers,
  (SELECT COUNT(*) FROM appointments a WHERE a.office_id=o.id AND a.status IN ('confirmed','completed')) AS bookings,
  (SELECT u.email FROM users u WHERE u.office_id=o.id AND u.role='owner' LIMIT 1) AS owner_email FROM offices o ORDER BY o.id DESC`).all()))

r.post('/offices', (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), slug, plan: z.enum(['basic', 'pro']).default('basic'), commission_rate: z.coerce.number().min(0).max(50).default(10),
    owner: z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email(), password: z.string().min(8, 'كلمة المرور 8 حروف على الأقل'), phone: z.string().max(20).optional(), specialty: z.string().max(60).optional(), city: z.string().max(60).optional() }) }), req.body)
  if (db.prepare('SELECT 1 FROM offices WHERE slug=?').get(b.slug)) throw new HttpError(409, 'الـ sub-domain مستخدم')
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(b.owner.email)) throw new HttpError(409, 'البريد ده مستخدم قبل كده')
  const id = db.transaction(() => {
    const oid = db.prepare('INSERT INTO offices (name,slug,plan,commission_rate,status) VALUES (?,?,?,?,?)').run(b.name, b.slug, b.plan, b.commission_rate, 'active').lastInsertRowid
    addStaff(oid, b.owner, 'owner')
    return oid
  })()
  res.status(201).json({ id })
})

r.patch('/offices/:id', (req, res) => {
  const o = office(req.params.id)
  const b = parse(z.object({ status: z.enum(['active', 'suspended', 'pending']).optional(), plan: z.enum(['basic', 'pro']).optional(), commission_rate: z.coerce.number().min(0).max(50).optional(), name: z.string().trim().min(2).max(80).optional() }), req.body)
  patchSql('offices', o.id, b)
  res.json({ ok: true })
})

/** Records a subscription payment and extends the office's subscription by N months (from today or from current expiry, whichever is later). */
r.post('/offices/:id/subscription', (req, res) => {
  const o = office(req.params.id)
  const b = parse(z.object({ amount: z.coerce.number().int().min(1), months: z.coerce.number().int().min(1).max(36).default(1) }), req.body)
  const base = o.subscription_until && o.subscription_until > nowLocal().slice(0, 10) ? new Date(o.subscription_until + 'T00:00:00Z') : new Date(nowLocal().slice(0, 10) + 'T00:00:00Z')
  base.setUTCMonth(base.getUTCMonth() + b.months)
  const until = base.toISOString().slice(0, 10)
  db.transaction(() => {
    db.prepare(`INSERT INTO payments (office_id,kind,amount,method,status,created_by) VALUES (?,'subscription',?,'transfer','paid',?)`).run(o.id, b.amount, req.user.id)
    db.prepare('UPDATE offices SET subscription_until=? WHERE id=?').run(until, o.id)
  })()
  res.json({ subscription_until: until })
})

r.get('/payments', (req, res) => {
  const kind = ['consultation', 'subscription'].includes(req.query.kind) ? req.query.kind : null
  const rows = db.prepare(`SELECT p.id,p.kind,p.amount,p.commission,p.method,p.status,p.created_at,o.name AS office_name FROM payments p JOIN offices o ON o.id=p.office_id
    WHERE p.kind<>'case_fee' AND (@k IS NULL OR p.kind=@k) ORDER BY p.id DESC LIMIT 300`).all({ k: kind })
  const paid = rows.filter(x => x.status === 'paid')
  res.json({ rows, totals: { gross: paid.reduce((s, x) => s + x.amount, 0), commissions: paid.reduce((s, x) => s + x.commission, 0), subscriptions: paid.filter(x => x.kind === 'subscription').reduce((s, x) => s + x.amount, 0) } })
})

r.get('/reviews', (_req, res) => res.json(db.prepare(`SELECT v.id,v.author,v.rating,v.comment,v.hidden,v.created_at,u.name AS lawyer_name,o.name AS office_name FROM reviews v JOIN users u ON u.id=v.lawyer_id JOIN offices o ON o.id=v.office_id ORDER BY v.id DESC LIMIT 300`).all()))
r.patch('/reviews/:id', (req, res) => {
  const b = parse(z.object({ hidden: z.boolean() }), req.body)
  if (!db.prepare('UPDATE reviews SET hidden=? WHERE id=?').run(+b.hidden, Number(req.params.id)).changes) throw notFound()
  res.json({ ok: true })
})

r.get('/complaints', (_req, res) => res.json(db.prepare(`SELECT c.*, u.name AS lawyer_name, o.name AS office_name FROM complaints c LEFT JOIN users u ON u.id=c.lawyer_id LEFT JOIN offices o ON o.id=c.office_id ORDER BY (c.status='resolved'), c.id DESC LIMIT 300`).all()))
r.patch('/complaints/:id', (req, res) => {
  const b = parse(z.object({ status: z.enum(['open', 'in_review', 'resolved']), resolution: z.string().max(2000).default('') }), req.body)
  if (!db.prepare('UPDATE complaints SET status=?, resolution=? WHERE id=?').run(b.status, b.resolution, Number(req.params.id)).changes) throw notFound()
  res.json({ ok: true })
})
export default r
