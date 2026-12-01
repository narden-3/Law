import { Router } from 'express'
import crypto from 'node:crypto'
import { db, slotsFor, expirePending, nowLocal } from '../db.js'
import { HttpError, bad, notFound, parse, z_ as z, phone, isoDate, isoDateTime } from '../util.js'
import { createMeeting } from '../zoom.js'
import rateLimit from 'express-rate-limit'

const r = Router()
const writeLimit = rateLimit({ windowMs: 10 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'طلبات كتير، جرّب بعد شوية' } })

const LAWYER_SELECT = `SELECT u.id, u.name, p.specialty, p.city, p.bio, p.address, p.price_office, p.price_online,
  COALESCE((SELECT ROUND(AVG(rating),1) FROM reviews v WHERE v.lawyer_id=u.id AND v.hidden=0),0) AS rating,
  (SELECT COUNT(*) FROM reviews v WHERE v.lawyer_id=u.id AND v.hidden=0) AS reviews_count
  FROM users u JOIN lawyer_profiles p ON p.user_id=u.id JOIN offices o ON o.id=u.office_id
  WHERE u.active=1 AND u.role IN ('owner','lawyer') AND p.is_public=1 AND o.status='active'`
const like = s => '%' + s.replace(/[%_\\]/g, '\\$&') + '%'
const out = l => ({ ...l, id: String(l.id) })

r.get('/lawyers', (req, res) => {
  const { specialty = '', city = '', q = '' } = req.query
  const rows = db.prepare(`${LAWYER_SELECT} AND (@s='' OR p.specialty=@s) AND p.city LIKE @c ESCAPE '\\' AND u.name LIKE @q ESCAPE '\\' ORDER BY rating DESC, reviews_count DESC LIMIT 60`)
    .all({ s: String(specialty), c: like(String(city)), q: like(String(q)) })
  res.json(rows.map(out))
})

r.get('/lawyers/:id', (req, res) => {
  const l = db.prepare(`${LAWYER_SELECT} AND u.id=?`).get(Number(req.params.id))
  if (!l) throw notFound('المحامي غير موجود')
  const reviews = db.prepare('SELECT id, author, rating, comment FROM reviews WHERE lawyer_id=? AND hidden=0 ORDER BY id DESC LIMIT 50').all(l.id)
  res.json({ ...out(l), reviews })
})

r.get('/lawyers/:id/slots', (req, res) => {
  const date = parse(isoDate, req.query.date)
  res.json(slotsFor(Number(req.params.id), date))
})

r.post('/bookings', writeLimit, (req, res) => {
  const b = parse(z.object({ lawyer_id: z.coerce.number().int(), starts_at: isoDateTime, kind: z.enum(['office', 'online']), name: z.string().trim().min(2).max(80), phone }), req.body)
  const L = db.prepare(`${LAWYER_SELECT} AND u.id=?`).get(b.lawyer_id)
  if (!L) throw notFound('المحامي غير موجود')
  const startsAt = b.starts_at.length === 16 ? b.starts_at + ':00' : b.starts_at
  if (!slotsFor(L.id, startsAt.slice(0, 10)).includes(startsAt)) throw new HttpError(409, 'الميعاد ده اتحجز أو مش متاح، اختار ميعاد تاني')
  const price = b.kind === 'online' ? L.price_online : L.price_office
  const office = db.prepare('SELECT office_id, (SELECT slot_minutes FROM lawyer_profiles WHERE user_id=?) AS dur FROM users WHERE id=?').get(L.id, L.id)
  const code = 'BK-' + crypto.randomBytes(4).toString('hex').toUpperCase()
  try {
    db.prepare(`INSERT INTO appointments (code,office_id,lawyer_id,client_name,client_phone,kind,starts_at,duration,price,source) VALUES (?,?,?,?,?,?,?,?,?,'web')`)
      .run(code, office.office_id, L.id, b.name, b.phone, b.kind, startsAt, office.dur, price)
  } catch (e) { if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'الميعاد ده اتحجز لسه حالًا'); throw e }
  res.status(201).json({ id: code, starts_at: startsAt, kind: b.kind, price, status: 'pending_payment' })
})

/** Marks a booking paid: creates the payment (with platform commission), confirms the slot, creates Zoom for online. */
export async function confirmPayment(code, method = 'online') {
  const a = db.prepare('SELECT * FROM appointments WHERE code=?').get(code)
  if (!a) throw notFound('الحجز غير موجود')
  if (a.status === 'pending_payment') {
    const rate = db.prepare('SELECT commission_rate FROM offices WHERE id=?').get(a.office_id).commission_rate
    // upsert client in the office's CRM by phone
    let c = db.prepare('SELECT id FROM clients WHERE office_id=? AND phone=?').get(a.office_id, a.client_phone)
    if (!c) c = { id: db.prepare('INSERT INTO clients (office_id,name,phone) VALUES (?,?,?)').run(a.office_id, a.client_name, a.client_phone).lastInsertRowid }
    let zoom = ''
    if (a.kind === 'online') zoom = await createMeeting({ topic: `استشارة قانونية - ${a.client_name}`, startsAt: a.starts_at, minutes: a.duration })
    db.transaction(() => {
      const upd = db.prepare(`UPDATE appointments SET status='confirmed', client_id=?, zoom_url=? WHERE id=? AND status='pending_payment'`).run(c.id, zoom, a.id)
      if (upd.changes) db.prepare(`INSERT INTO payments (office_id,client_id,appointment_id,kind,amount,commission,method,status) VALUES (?,?,?,'consultation',?,?,?,'paid')`)
        .run(a.office_id, c.id, a.id, Math.max(a.price, 1), Math.round(a.price * rate / 100), method)
    })()
  }
  const f = db.prepare('SELECT code AS id, starts_at, kind, status, zoom_url FROM appointments WHERE code=?').get(code)
  return f
}

// DEV ONLY: instant confirmation. In production (PAYMENT_MODE=gateway) payment is confirmed only by the signed webhook.
r.post('/bookings/:code/pay', writeLimit, async (req, res) => {
  if (process.env.PAYMENT_MODE !== 'stub') throw new HttpError(501, 'الدفع يتم عبر بوابة الدفع')
  expirePending()
  const a = db.prepare('SELECT status FROM appointments WHERE code=?').get(req.params.code)
  if (a?.status === 'cancelled') throw new HttpError(410, 'انتهت مهلة الحجز، احجز من جديد')
  res.json(await confirmPayment(req.params.code, 'stub'))
})

r.post('/reviews', writeLimit, (req, res) => {
  const b = parse(z.object({ booking: z.string().trim().toUpperCase(), phone, rating: z.coerce.number().int().min(1).max(5), comment: z.string().trim().min(2).max(1000) }), req.body)
  const a = db.prepare(`SELECT * FROM appointments WHERE code=? AND client_phone=? AND status IN ('confirmed','completed')`).get(b.booking, b.phone)
  if (!a) throw new HttpError(400, 'رقم الحجز أو الموبايل غير صحيح')
  if (a.starts_at > nowLocal()) throw new HttpError(400, 'تقدر تقيّم بعد ميعاد الاستشارة')
  if (db.prepare('SELECT 1 FROM reviews WHERE appointment_id=?').get(a.id)) throw new HttpError(409, 'قيّمت الحجز ده قبل كده')
  db.prepare('INSERT INTO reviews (office_id,lawyer_id,appointment_id,author,rating,comment) VALUES (?,?,?,?,?,?)').run(a.office_id, a.lawyer_id, a.id, a.client_name, b.rating, b.comment)
  res.status(201).json({ ok: true })
})

r.post('/complaints', writeLimit, (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2).max(80), phone, body: z.string().trim().min(5).max(2000), lawyer_id: z.coerce.number().int().optional() }), req.body)
  const l = b.lawyer_id && db.prepare('SELECT id, office_id FROM users WHERE id=?').get(b.lawyer_id)
  db.prepare('INSERT INTO complaints (office_id,lawyer_id,name,phone,body) VALUES (?,?,?,?,?)').run(l?.office_id ?? null, l?.id ?? null, b.name, b.phone, b.body)
  res.status(201).json({ ok: true })
})

r.get('/office/:slug', (req, res) => {
  const o = db.prepare(`SELECT name, slug FROM offices WHERE slug=? AND status='active'`).get(req.params.slug)
  if (!o) throw notFound('المكتب غير موجود')
  res.json(o)
})
export default r
