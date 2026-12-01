import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import crypto from 'node:crypto'
import { HttpError } from './util.js'
import authRoutes from './routes/auth.js'
import publicRoutes, { confirmPayment } from './routes/public.js'
import officeRoutes from './routes/office.js'
import adminRoutes from './routes/admin.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(helmet())
  const origins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174').split(',').map(s => s.trim()).filter(Boolean)
  const rx = process.env.CORS_REGEX ? new RegExp(process.env.CORS_REGEX) : null // e.g. ^https://([a-z0-9-]+\.)?kanon\.com$
  app.use(cors({ origin: (o, cb) => cb(null, !o || origins.includes(o) || !!rx?.test(o)) }))
  app.use(express.json({ limit: '100kb', verify: (req, _res, buf) => { req.rawBody = buf } }))

  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  app.use('/api/auth', authRoutes)
  app.use('/api/public', publicRoutes)
  app.use('/api/office', officeRoutes)
  app.use('/api/admin', adminRoutes)

  // Payment gateway callback — authenticated by HMAC of the raw body, never by user session.
  app.post('/api/webhooks/payment', async (req, res) => {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET
    if (!secret) throw new HttpError(503, 'webhook غير مفعّل')
    const sig = Buffer.from(String(req.headers['x-signature'] || ''), 'hex')
    const mac = crypto.createHmac('sha256', secret).update(req.rawBody || '').digest()
    if (sig.length !== mac.length || !crypto.timingSafeEqual(sig, mac)) throw new HttpError(401, 'توقيع غير صحيح')
    if (req.body?.status === 'paid' && typeof req.body.booking === 'string') await confirmPayment(req.body.booking, 'gateway')
    res.json({ ok: true })
  })

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'المسار غير موجود')))
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') err = new HttpError(400, 'JSON غير صحيح')
    if (err.code === 'LIMIT_FILE_SIZE') err = new HttpError(400, 'الملف أكبر من 10 ميجا')
    if (err.status) return res.status(err.status).json({ error: err.message })
    console.error(err)
    res.status(500).json({ error: 'حصل خطأ في السيرفر' })
  })
  return app
}
