import { Router } from 'express'
import bcrypt from 'bcryptjs'
import multer from 'multer'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { db, slotsFor, nowLocal } from '../db.js'
import { auth } from '../auth.js'
import { HttpError, bad, notFound, own, parse, z_ as z, phone, isoDate, isoDateTime, hhmm, patchSql } from '../util.js'
import { createMeeting } from '../zoom.js'

const r = Router()
r.use(auth('owner', 'lawyer', 'agent'))
const owner = auth('owner')
const UPLOADS = path.resolve(process.env.UPLOAD_DIR || './uploads')
const today = () => nowLocal().slice(0, 10)
const money = z.coerce.number().int().min(0).max(100_000_000)
/** lawyers only see their own appointments/cases; owner & agent see the whole office */
const mine = req => (req.user.role === 'lawyer' ? req.user.id : null)

// ---------- overview ----------
r.get('/overview', (req, res) => {
  const o = req.user.office_id, l = mine(req), t = today(), ym = t.slice(0, 7)
  const lw = l ? ' AND lawyer_id=@l' : ''
  const p = { o, l, t, ym }
  const one = (sql) => db.prepare(sql).get(p)
  res.json({
    today_appointments: one(`SELECT COUNT(*) n FROM appointments WHERE office_id=@o AND starts_at LIKE @t||'%' AND status IN ('confirmed','completed')${lw}`).n,
    upcoming: db.prepare(`SELECT id,client_name,kind,starts_at,status FROM appointments WHERE office_id=@o AND starts_at>=@t AND status='confirmed'${lw} ORDER BY starts_at LIMIT 6`).all(p),
    open_cases: one(`SELECT COUNT(*) n FROM cases WHERE office_id=@o AND status IN ('open','pending')${lw}`).n,
    clients: one('SELECT COUNT(*) n FROM clients WHERE office_id=@o').n,
    month_revenue: one(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE office_id=@o AND status='paid' AND kind<>'subscription' AND created_at LIKE @ym||'%'`).n,
    next_steps: db.prepare(`SELECT c.id,c.title,c.next_step,c.next_step_date,cl.name AS client_name FROM cases c JOIN clients cl ON cl.id=c.client_id
      WHERE c.office_id=@o AND c.status IN ('open','pending') AND c.next_step_date IS NOT NULL AND c.next_step_date>=@t${l ? ' AND c.lawyer_id=@l' : ''} ORDER BY c.next_step_date LIMIT 6`).all(p),
  })
})

// ---------- team (owner) ----------
r.get('/team', owner, (req, res) => res.json(db.prepare(`SELECT u.id,u.name,u.email,u.role,u.phone,u.active,p.specialty FROM users u LEFT JOIN lawyer_profiles p ON p.user_id=u.id WHERE u.office_id=? ORDER BY u.id`).all(req.user.office_id)))
r.get('/lawyers', (req, res) => res.json(db.prepare(`SELECT id,name FROM users WHERE office_id=? AND role IN ('owner','lawyer') AND active=1`).all(req.user.office_id)))

export function addStaff(officeId, b, role) {
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(b.email)) throw new HttpError(409, 'البريد ده مستخدم قبل كده')
  return db.transaction(() => {
    const id = db.prepare('INSERT INTO users (office_id,name,email,password_hash,role,phone) VALUES (?,?,?,?,?,?)').run(officeId, b.name, b.email, bcrypt.hashSync(b.password, 10), role, b.phone || null).lastInsertRowid
    if (role !== 'agent') {
      db.prepare('INSERT INTO lawyer_profiles (user_id,office_id,specialty,city) VALUES (?,?,?,?)').run(id, officeId, b.specialty || '', b.city || '')
      const ins = db.prepare('INSERT INTO availability (user_id,weekday,start,"end") VALUES (?,?,?,?)')
      for (const wd of [0, 1, 2, 3, 4]) ins.run(id, wd, '10:00', '16:00') // sensible default (Sun–Thu); edit in Settings
    }
    return id
  })()
}
r.post('/team', owner, (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email(), password: z.string().min(8, 'كلمة المرور 8 حروف على الأقل'),
    role: z.enum(['lawyer', 'agent']), phone: z.string().trim().max(20).optional(), specialty: z.string().max(60).optional(), city: z.string().max(60).optional() }), req.body)
  res.status(201).json({ id: addStaff(req.user.office_id, b, b.role) })
})
r.patch('/team/:id', owner, (req, res) => {
  const u = own('users', req.params.id, req.user.office_id)
  if (u.role === 'owner') throw new HttpError(400, 'مينفعش تعدّل صاحب المكتب')
  const b = parse(z.object({ active: z.boolean().optional(), name: z.string().trim().min(2).max(80).optional(), password: z.string().min(8).optional() }), req.body)
  const f = {}
  if (b.active !== undefined) f.active = +b.active
  if (b.name) f.name = b.name
  if (b.password) f.password_hash = bcrypt.hashSync(b.password, 10)
  patchSql('users', u.id, f)
  res.json({ ok: true })
})

// ---------- own public profile & availability ----------
r.get('/profile', auth('owner', 'lawyer'), (req, res) => res.json({
  ...db.prepare('SELECT specialty,city,bio,address,price_office,price_online,is_public,slot_minutes FROM lawyer_profiles WHERE user_id=?').get(req.user.id),
  availability: db.prepare('SELECT weekday,start,"end" AS end FROM availability WHERE user_id=? ORDER BY weekday,start').all(req.user.id),
}))
r.put('/profile', auth('owner', 'lawyer'), (req, res) => {
  const b = parse(z.object({ specialty: z.string().max(60), city: z.string().max(60), bio: z.string().max(1500), address: z.string().max(300),
    price_office: money, price_online: money, is_public: z.boolean(), slot_minutes: z.coerce.number().int().min(15).max(120),
    availability: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: hhmm, end: hhmm }).refine(a => a.start < a.end, 'ساعات غير صحيحة')).max(30) }), req.body)
  db.transaction(() => {
    db.prepare('UPDATE lawyer_profiles SET specialty=?,city=?,bio=?,address=?,price_office=?,price_online=?,is_public=?,slot_minutes=? WHERE user_id=?')
      .run(b.specialty, b.city, b.bio, b.address, b.price_office, b.price_online, +b.is_public, b.slot_minutes, req.user.id)
    db.prepare('DELETE FROM availability WHERE user_id=?').run(req.user.id)
    const ins = db.prepare('INSERT INTO availability (user_id,weekday,start,"end") VALUES (?,?,?,?)')
    b.availability.forEach(a => ins.run(req.user.id, a.weekday, a.start, a.end))
  })()
  res.json({ ok: true })
})

// ---------- appointments ----------
r.get('/appointments', (req, res) => {
  const q = parse(z.object({ from: isoDate.optional(), to: isoDate.optional(), status: z.string().optional() }), req.query)
  const l = mine(req)
  res.json(db.prepare(`SELECT a.*, u.name AS lawyer_name FROM appointments a JOIN users u ON u.id=a.lawyer_id WHERE a.office_id=@o
    AND a.status<>'pending_payment' AND (@from IS NULL OR a.starts_at>=@from) AND (@to IS NULL OR a.starts_at<@to||'T99') AND (@status IS NULL OR a.status=@status) AND (@l IS NULL OR a.lawyer_id=@l)
    ORDER BY a.starts_at LIMIT 500`).all({ o: req.user.office_id, from: q.from ?? null, to: q.to ?? null, status: q.status ?? null, l }))
})
r.post('/appointments', (req, res) => {
  const b = parse(z.object({ lawyer_id: z.coerce.number().int(), client_id: z.coerce.number().int(), starts_at: isoDateTime, kind: z.enum(['office', 'online']), price: money.default(0) }), req.body)
  const L = db.prepare(`SELECT u.id, p.slot_minutes FROM users u JOIN lawyer_profiles p ON p.user_id=u.id WHERE u.id=? AND u.office_id=? AND u.active=1`).get(b.lawyer_id, req.user.office_id)
  if (!L) throw notFound('المحامي غير موجود')
  if (req.user.role === 'lawyer' && L.id !== req.user.id) throw new HttpError(403, 'مش مسموح لك بالعملية دي')
  const c = own('clients', b.client_id, req.user.office_id)
  const s = b.starts_at.length === 16 ? b.starts_at + ':00' : b.starts_at
  try {
    const id = db.prepare(`INSERT INTO appointments (code,office_id,lawyer_id,client_id,client_name,client_phone,kind,starts_at,duration,status,price,source) VALUES (?,?,?,?,?,?,?,?,?,'confirmed',?,'office')`)
      .run('BK-' + crypto.randomBytes(4).toString('hex').toUpperCase(), req.user.office_id, L.id, c.id, c.name, c.phone || '-', b.kind, s, L.slot_minutes, b.price).lastInsertRowid
    res.status(201).json({ id })
  } catch (e) { if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'فيه حجز تاني في نفس الميعاد'); throw e }
})
r.patch('/appointments/:id', (req, res) => {
  const a = own('appointments', req.params.id, req.user.office_id)
  if (req.user.role === 'lawyer' && a.lawyer_id !== req.user.id) throw new HttpError(403, 'مش مسموح لك بالعملية دي')
  const b = parse(z.object({ status: z.enum(['confirmed', 'completed', 'cancelled', 'no_show']) }), req.body)
  patchSql('appointments', a.id, { status: b.status })
  res.json({ ok: true })
})
r.post('/appointments/:id/zoom', async (req, res) => {
  const a = own('appointments', req.params.id, req.user.office_id)
  if (a.kind !== 'online') throw bad('الموعد مش أونلاين')
  const url = await createMeeting({ topic: `استشارة قانونية - ${a.client_name}`, startsAt: a.starts_at, minutes: a.duration })
  if (!url) throw new HttpError(502, 'تعذر إنشاء اجتماع Zoom')
  patchSql('appointments', a.id, { zoom_url: url })
  res.json({ zoom_url: url })
})
r.get('/lawyers/:id/slots', (req, res) => {
  own('users', req.params.id, req.user.office_id)
  res.json(slotsFor(Number(req.params.id), parse(isoDate, req.query.date)))
})

// ---------- clients ----------
const clientBody = z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).default(''), email: z.string().trim().max(120).default('') })
r.get('/clients', (req, res) => {
  const q = '%' + String(req.query.q || '').replace(/[%_\\]/g, '\\$&') + '%'
  res.json(db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM cases k WHERE k.client_id=c.id) AS cases_count FROM clients c WHERE c.office_id=? AND (c.name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\') ORDER BY c.id DESC LIMIT 200`).all(req.user.office_id, q, q))
})
r.post('/clients', (req, res) => {
  const b = parse(clientBody, req.body)
  res.status(201).json({ id: db.prepare('INSERT INTO clients (office_id,name,phone,email) VALUES (?,?,?,?)').run(req.user.office_id, b.name, b.phone, b.email).lastInsertRowid })
})
r.patch('/clients/:id', (req, res) => {
  const c = own('clients', req.params.id, req.user.office_id)
  patchSql('clients', c.id, parse(clientBody.partial(), req.body))
  res.json({ ok: true })
})
const accountOf = (o, clientId) => db.prepare(`SELECT
  COALESCE((SELECT SUM(fee_total) FROM cases WHERE office_id=@o AND client_id=@c),0) AS fees,
  COALESCE((SELECT SUM(amount) FROM payments WHERE office_id=@o AND client_id=@c AND kind='case_fee' AND status='paid'),0) AS paid`).get({ o, c: clientId })
r.get('/clients/:id', (req, res) => {
  const o = req.user.office_id, c = own('clients', req.params.id, o), l = mine(req)
  const acc = accountOf(o, c.id)
  res.json({ ...c,
    cases: db.prepare(`SELECT id,title,status,next_step,next_step_date,fee_total FROM cases WHERE office_id=? AND client_id=?${l ? ' AND lawyer_id=' + l : ''} ORDER BY id DESC`).all(o, c.id),
    documents: db.prepare('SELECT id,kind,title,original_name,size,case_id,created_at FROM documents WHERE office_id=? AND client_id=? ORDER BY id DESC').all(o, c.id),
    notes: db.prepare('SELECT n.id,n.body,n.case_id,n.created_at,n.author_id,u.name AS author FROM notes n JOIN users u ON u.id=n.author_id WHERE n.office_id=? AND n.client_id=? ORDER BY n.id DESC').all(o, c.id),
    payments: db.prepare(`SELECT id,kind,amount,method,status,case_id,created_at FROM payments WHERE office_id=? AND client_id=? ORDER BY id DESC`).all(o, c.id),
    account: { fees: acc.fees, paid: acc.paid, remaining: Math.max(acc.fees - acc.paid, 0) } })
})

// ---------- cases ----------
const caseBody = z.object({ client_id: z.coerce.number().int(), lawyer_id: z.coerce.number().int(), title: z.string().trim().min(2).max(150), case_number: z.string().max(40).default(''),
  court: z.string().max(100).default(''), type: z.string().max(60).default(''), fee_total: money.default(0), next_step: z.string().max(300).default(''), next_step_date: isoDate.nullable().default(null) })
r.get('/cases', (req, res) => {
  const l = mine(req), st = req.query.status ? String(req.query.status) : null
  res.json(db.prepare(`SELECT c.id,c.title,c.case_number,c.court,c.status,c.next_step,c.next_step_date,c.fee_total,cl.name AS client_name,u.name AS lawyer_name FROM cases c
    JOIN clients cl ON cl.id=c.client_id JOIN users u ON u.id=c.lawyer_id WHERE c.office_id=@o AND (@st IS NULL OR c.status=@st) AND (@l IS NULL OR c.lawyer_id=@l)
    ORDER BY c.next_step_date IS NULL, c.next_step_date, c.id DESC LIMIT 300`).all({ o: req.user.office_id, st, l }))
})
r.post('/cases', (req, res) => {
  const b = parse(caseBody, req.body)
  own('clients', b.client_id, req.user.office_id)
  const lw = db.prepare(`SELECT id FROM users WHERE id=? AND office_id=? AND role IN ('owner','lawyer') AND active=1`).get(b.lawyer_id, req.user.office_id)
  if (!lw) throw notFound('المحامي غير موجود')
  if (req.user.role === 'lawyer' && lw.id !== req.user.id) throw new HttpError(403, 'مش مسموح لك بالعملية دي')
  const id = db.prepare(`INSERT INTO cases (office_id,client_id,lawyer_id,title,case_number,court,type,fee_total,next_step,next_step_date) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.office_id, b.client_id, b.lawyer_id, b.title, b.case_number, b.court, b.type, b.fee_total, b.next_step, b.next_step_date).lastInsertRowid
  res.status(201).json({ id })
})
function ownCase(req) {
  const c = own('cases', req.params.id, req.user.office_id)
  if (req.user.role === 'lawyer' && c.lawyer_id !== req.user.id) throw new HttpError(403, 'مش مسموح لك بالعملية دي')
  return c
}
r.get('/cases/:id', (req, res) => {
  const c = ownCase(req), o = req.user.office_id
  res.json({ ...c,
    client: db.prepare('SELECT id,name,phone FROM clients WHERE id=?').get(c.client_id),
    events: db.prepare('SELECT e.id,e.kind,e.body,e.event_date,u.name AS author FROM case_events e LEFT JOIN users u ON u.id=e.created_by WHERE e.office_id=? AND e.case_id=? ORDER BY e.event_date DESC, e.id DESC').all(o, c.id),
    notes: db.prepare('SELECT n.id,n.body,n.created_at,n.author_id,u.name AS author FROM notes n JOIN users u ON u.id=n.author_id WHERE n.office_id=? AND n.case_id=? ORDER BY n.id DESC').all(o, c.id),
    documents: db.prepare('SELECT id,kind,title,original_name,size,created_at FROM documents WHERE office_id=? AND case_id=? ORDER BY id DESC').all(o, c.id),
    paid: db.prepare(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE office_id=? AND case_id=? AND kind='case_fee' AND status='paid'`).get(o, c.id).n })
})
r.patch('/cases/:id', (req, res) => {
  const c = ownCase(req)
  const b = parse(caseBody.omit({ client_id: true }).partial().extend({ status: z.enum(['open', 'pending', 'won', 'lost', 'closed']).optional() }), req.body)
  if (b.lawyer_id && !db.prepare(`SELECT 1 FROM users WHERE id=? AND office_id=? AND role IN ('owner','lawyer')`).get(b.lawyer_id, req.user.office_id)) throw notFound('المحامي غير موجود')
  if (b.lawyer_id && req.user.role === 'lawyer' && b.lawyer_id !== req.user.id) throw new HttpError(403, 'مش مسموح لك بالعملية دي')
  patchSql('cases', c.id, b)
  res.json({ ok: true })
})
r.post('/cases/:id/events', (req, res) => {
  const c = ownCase(req)
  const b = parse(z.object({ kind: z.enum(['session', 'update', 'filing', 'judgment']).default('update'), body: z.string().trim().min(2).max(1000), event_date: isoDate.default(today()) }), req.body)
  res.status(201).json({ id: db.prepare('INSERT INTO case_events (office_id,case_id,kind,body,event_date,created_by) VALUES (?,?,?,?,?,?)').run(req.user.office_id, c.id, b.kind, b.body, b.event_date, req.user.id).lastInsertRowid })
})

// ---------- documents ----------
const ALLOWED = new Set(['application/pdf', 'image/jpeg', 'image/png', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
const upload = multer({ storage: multer.diskStorage({
  destination: (req, _f, cb) => { const d = path.join(UPLOADS, String(req.user.office_id)); fs.mkdirSync(d, { recursive: true }); cb(null, d) },
  filename: (_r, _f, cb) => cb(null, crypto.randomUUID()) }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 }, fileFilter: (_r, f, cb) => ALLOWED.has(f.mimetype) ? cb(null, true) : cb(new HttpError(400, 'نوع الملف غير مدعوم (PDF / صور / Word)')) })
r.post('/clients/:id/documents', upload.single('file'), (req, res) => {
  const o = req.user.office_id
  try {
    const c = own('clients', req.params.id, o)
    if (!req.file) throw bad('اختار ملف')
    const b = parse(z.object({ kind: z.enum(['poa', 'contract', 'case_paper', 'other']).default('other'), title: z.string().trim().max(150).optional(), case_id: z.coerce.number().int().optional() }), req.body)
    if (b.case_id) { const k = own('cases', b.case_id, o); if (k.client_id !== c.id) throw bad() }
    const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8') // multer decodes names as latin1
    const id = db.prepare('INSERT INTO documents (office_id,client_id,case_id,kind,title,stored_name,original_name,mime,size,uploaded_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(o, c.id, b.case_id ?? null, b.kind, b.title || name, req.file.filename, name.slice(0, 200), req.file.mimetype, req.file.size, req.user.id).lastInsertRowid
    res.status(201).json({ id })
  } catch (e) { if (req.file) fs.rmSync(req.file.path, { force: true }); throw e }
})
r.get('/documents/:id/download', (req, res) => {
  const d = own('documents', req.params.id, req.user.office_id)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.download(path.join(UPLOADS, String(d.office_id), d.stored_name), d.original_name)
})
r.delete('/documents/:id', auth('owner', 'lawyer'), (req, res) => {
  const d = own('documents', req.params.id, req.user.office_id)
  db.prepare('DELETE FROM documents WHERE id=?').run(d.id)
  fs.rmSync(path.join(UPLOADS, String(d.office_id), d.stored_name), { force: true })
  res.json({ ok: true })
})

// ---------- notes ----------
r.post('/notes', (req, res) => {
  const b = parse(z.object({ client_id: z.coerce.number().int().optional(), case_id: z.coerce.number().int().optional(), body: z.string().trim().min(1).max(2000) })
    .refine(v => v.client_id || v.case_id, 'لازم عميل أو قضية'), req.body)
  let client_id = null
  if (b.case_id) client_id = own('cases', b.case_id, req.user.office_id).client_id
  if (b.client_id) { own('clients', b.client_id, req.user.office_id); client_id = b.client_id }
  res.status(201).json({ id: db.prepare('INSERT INTO notes (office_id,client_id,case_id,author_id,body) VALUES (?,?,?,?,?)').run(req.user.office_id, client_id, b.case_id ?? null, req.user.id, b.body).lastInsertRowid })
})
r.delete('/notes/:id', (req, res) => {
  const n = own('notes', req.params.id, req.user.office_id)
  if (n.author_id !== req.user.id && req.user.role !== 'owner') throw new HttpError(403, 'مش مسموح لك بالعملية دي')
  db.prepare('DELETE FROM notes WHERE id=?').run(n.id)
  res.json({ ok: true })
})

// ---------- accounts ----------
r.get('/accounts', (req, res) => {
  const l = mine(req)
  const rows = db.prepare(`SELECT cl.id, cl.name, cl.phone,
    COALESCE((SELECT SUM(fee_total) FROM cases k WHERE k.client_id=cl.id AND k.office_id=@o AND (@l IS NULL OR k.lawyer_id=@l)),0) AS fees,
    COALESCE((SELECT SUM(amount) FROM payments p WHERE p.client_id=cl.id AND p.office_id=@o AND p.kind='case_fee' AND p.status='paid'),0) AS paid
    FROM clients cl WHERE cl.office_id=@o ORDER BY cl.name`).all({ o: req.user.office_id, l })
  const list = rows.filter(x => x.fees || x.paid).map(x => ({ ...x, remaining: Math.max(x.fees - x.paid, 0) }))
  res.json({ clients: list, totals: list.reduce((t, x) => ({ fees: t.fees + x.fees, paid: t.paid + x.paid, remaining: t.remaining + x.remaining }), { fees: 0, paid: 0, remaining: 0 }) })
})
r.post('/payments', (req, res) => {
  const b = parse(z.object({ client_id: z.coerce.number().int(), case_id: z.coerce.number().int().optional(), amount: z.coerce.number().int().min(1).max(100_000_000),
    method: z.enum(['cash', 'transfer', 'card']).default('cash') }), req.body)
  const c = own('clients', b.client_id, req.user.office_id)
  if (b.case_id) {
    const k = ownCase({ ...req, params: { id: b.case_id } })
    if (k.client_id !== c.id) throw bad()
    const paid = db.prepare(`SELECT COALESCE(SUM(amount),0) n FROM payments WHERE case_id=? AND kind='case_fee' AND status='paid'`).get(k.id).n
    if (paid + b.amount > k.fee_total) throw bad('المبلغ أكبر من المتبقي على القضية')
  }
  res.status(201).json({ id: db.prepare(`INSERT INTO payments (office_id,client_id,case_id,kind,amount,method,created_by) VALUES (?,?,?,'case_fee',?,?,?)`).run(req.user.office_id, c.id, b.case_id ?? null, b.amount, b.method, req.user.id).lastInsertRowid })
})
export default r
