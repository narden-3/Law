import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'
import { db } from './db.js'
import { HttpError } from './util.js'

const prod = process.env.NODE_ENV === 'production'
if (prod && !process.env.JWT_SECRET) throw new Error('JWT_SECRET is required in production')
const SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex')

export const sign = u => jwt.sign({ sub: u.id }, SECRET, { expiresIn: '12h' })

/** Loads the user fresh on every request so deactivation / office suspension takes effect immediately. */
export function auth(...roles) {
  return (req, _res, next) => {
    try {
      const h = req.headers.authorization || ''
      if (!h.startsWith('Bearer ')) throw new HttpError(401, 'سجّل الدخول الأول')
      let id
      try { id = jwt.verify(h.slice(7), SECRET).sub } catch { throw new HttpError(401, 'الجلسة انتهت، سجّل الدخول تاني') }
      const u = db.prepare(`SELECT u.id,u.office_id,u.name,u.email,u.role,u.active,o.status AS office_status,o.slug AS office_slug,o.name AS office_name
        FROM users u LEFT JOIN offices o ON o.id=u.office_id WHERE u.id=?`).get(id)
      if (!u || !u.active) throw new HttpError(401, 'الحساب غير مفعّل')
      if (u.role !== 'admin' && u.office_status !== 'active') throw new HttpError(403, 'المكتب موقوف، تواصل مع إدارة المنصة')
      if (roles.length && !roles.includes(u.role)) throw new HttpError(403, 'مش مسموح لك بالعملية دي')
      req.user = u
      next()
    } catch (e) { next(e) }
  }
}
