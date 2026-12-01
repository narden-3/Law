import { Router } from 'express'
import bcrypt from 'bcryptjs'
import rateLimit from 'express-rate-limit'
import { db } from '../db.js'
import { auth, sign } from '../auth.js'
import { HttpError, parse, z_ as z } from '../util.js'

const r = Router()
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'محاولات كتير، جرّب بعد شوية' } })
const DUMMY = bcrypt.hashSync('x', 10) // equalise timing for unknown emails

r.post('/login', limiter, (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1), office: z.string().optional() }), req.body)
  const u = db.prepare(`SELECT u.*, o.slug, o.status AS office_status FROM users u LEFT JOIN offices o ON o.id=u.office_id WHERE u.email=?`).get(b.email)
  const ok = bcrypt.compareSync(b.password, u?.password_hash || DUMMY)
  // `office` = sub-domain slug the user is logging in from; a user can only sign in to their own office's sub-domain
  if (!u || !ok || !u.active || (b.office && u.role !== 'admin' && u.slug !== b.office)) throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة')
  if (u.role !== 'admin' && u.office_status !== 'active') throw new HttpError(403, 'المكتب موقوف، تواصل مع إدارة المنصة')
  res.json({ token: sign(u), user: { id: u.id, name: u.name, email: u.email, role: u.role, office_id: u.office_id } })
})

r.get('/me', auth(), (req, res) => res.json(req.user))

r.post('/password', auth(), (req, res) => {
  const b = parse(z.object({ current: z.string(), next: z.string().min(8, 'كلمة المرور 8 حروف على الأقل') }), req.body)
  const u = db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.user.id)
  if (!bcrypt.compareSync(b.current, u.password_hash)) throw new HttpError(400, 'كلمة المرور الحالية غلط')
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(b.next, 10), req.user.id)
  res.json({ ok: true })
})
export default r
