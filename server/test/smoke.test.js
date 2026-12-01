import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import bcrypt from 'bcryptjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kanon-'))
process.env.DB_FILE = path.join(tmp, 't.db'); process.env.UPLOAD_DIR = path.join(tmp, 'up'); process.env.PAYMENT_MODE = 'stub'
process.env.DEMO_PASSWORD = 'Demo#12345'; process.env.ADMIN_PASSWORD = 'Admin#12345'
await import('../src/seed.js')
const { createApp } = await import('../src/app.js')
const { db } = await import('../src/db.js')

let base, server
before(() => new Promise(r => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}/api`; r() }) }))
after(() => server.close())

const call = async (m, p, body, token, raw) => {
  const r = await fetch(base + p, { method: m, headers: { ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: raw ? body : body && JSON.stringify(body) })
  return { s: r.status, j: await r.json().catch(() => ({})) }
}
const login = async (email, password = 'Demo#12345') => (await call('POST', '/auth/login', { email, password })).j.token
const nextWeekday = () => { const d = new Date(Date.now() + 3 * 864e5); while (![0, 1, 2, 3, 4].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }

test('public search, slots, booking, pay, double-booking, review gate', async () => {
  const list = await call('GET', '/public/lawyers?specialty=' + encodeURIComponent('جنائي'))
  assert.equal(list.j.length, 1)
  const id = list.j[0].id, date = nextWeekday()
  const slots = (await call('GET', `/public/lawyers/${id}/slots?date=${date}`)).j
  assert.ok(slots.length > 5)
  const b = { lawyer_id: id, starts_at: slots[0], kind: 'online', name: 'علي محمود', phone: '01099998888' }
  const bk = await call('POST', '/public/bookings', b)
  assert.equal(bk.s, 201); assert.equal(bk.j.price, 450)
  assert.equal((await call('POST', '/public/bookings', { ...b, name: 'تاني' })).s, 409)
  const paid = await call('POST', `/public/bookings/${bk.j.id}/pay`)
  assert.equal(paid.j.status, 'confirmed'); assert.match(paid.j.zoom_url, /zoom\.us/)
  assert.equal((await call('POST', '/public/reviews', { booking: bk.j.id, phone: '01099998888', rating: 5, comment: 'ممتاز' })).s, 400) // future appointment
  assert.equal((await call('POST', '/public/reviews', { booking: bk.j.id, phone: '01000000000', rating: 5, comment: 'ممتاز' })).s, 400) // wrong phone
  // commission = 10% of 450
  assert.equal(db.prepare(`SELECT commission FROM payments WHERE kind='consultation'`).get().commission, 45)
  // review after the appointment time
  db.prepare(`UPDATE appointments SET starts_at='2020-01-01T10:00:00' WHERE code=?`).run(bk.j.id)
  assert.equal((await call('POST', '/public/reviews', { booking: bk.j.id, phone: '01099998888', rating: 4, comment: 'ممتاز' })).s, 201)
  assert.equal((await call('POST', '/public/reviews', { booking: bk.j.id, phone: '01099998888', rating: 4, comment: 'تاني' })).s, 409)
  assert.equal((await call('GET', '/public/lawyers/' + id)).j.reviews_count, 1)
})

test('auth guards & role checks', async () => {
  assert.equal((await call('GET', '/office/overview')).s, 401)
  assert.equal((await call('POST', '/auth/login', { email: 'ahmed@kanon.com', password: 'bad' })).s, 401)
  const agent = await login('mona@kanon.com'), lawyer = await login('omar@kanon.com'), owner = await login('ahmed@kanon.com')
  assert.equal((await call('GET', '/team'.replace('/team', '/office/team'), null, agent)).s, 403)
  assert.equal((await call('GET', '/admin/overview', null, owner)).s, 403)
  assert.equal((await call('GET', '/office/team', null, owner)).s, 200)
  // lawyer only sees own cases (sample case belongs to owner Ahmed)
  assert.equal((await call('GET', '/office/cases', null, lawyer)).j.length, 0)
  assert.equal((await call('GET', '/office/cases', null, owner)).j.length, 1)
  assert.equal((await call('GET', '/office/cases/1', null, lawyer)).s, 403)
})

test('tenant isolation between offices', async () => {
  const sara = await login('sara@kanon.com'), ahmed = await login('ahmed@kanon.com')
  assert.equal((await call('GET', '/office/clients', null, sara)).j.length, 0)
  assert.equal((await call('GET', '/office/clients/1', null, sara)).s, 404)
  assert.equal((await call('GET', '/office/cases/1', null, sara)).s, 404)
  assert.equal((await call('POST', '/office/cases', { client_id: 1, lawyer_id: 3, title: 'xx' }, sara)).s, 404)
  assert.equal((await call('POST', '/office/payments', { client_id: 1, amount: 10 }, sara)).s, 404)
  assert.equal((await call('PATCH', '/office/team/2', { active: false }, sara)).s, 404)
  // documents: upload as Ahmed, cannot be downloaded by Sara
  const fd = new FormData(); fd.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'عقد.pdf'); fd.append('kind', 'contract'); fd.append('case_id', '1')
  const up = await call('POST', '/office/clients/1/documents', fd, ahmed, true)
  assert.equal(up.s, 201)
  assert.equal((await fetch(`${base}/office/documents/${up.j.id}/download`, { headers: { Authorization: 'Bearer ' + ahmed } })).status, 200)
  assert.equal((await fetch(`${base}/office/documents/${up.j.id}/download`, { headers: { Authorization: 'Bearer ' + sara } })).status, 404)
  const bad = new FormData(); bad.append('file', new Blob(['MZ'], { type: 'application/x-msdownload' }), 'a.exe')
  assert.equal((await call('POST', '/office/clients/1/documents', bad, ahmed, true)).s, 400)
})

test('accounts, payments cap, suspension and admin flows', async () => {
  const ahmed = await login('ahmed@kanon.com'), admin = await login('admin@kanon.com', 'Admin#12345')
  const acc = (await call('GET', '/office/accounts', null, ahmed)).j
  assert.deepEqual(acc.totals, { fees: 20000, paid: 8000, remaining: 12000 })
  assert.equal((await call('POST', '/office/payments', { client_id: 1, case_id: 1, amount: 13000 }, ahmed)).s, 400)
  assert.equal((await call('POST', '/office/payments', { client_id: 1, case_id: 1, amount: 12000 }, ahmed)).s, 201)
  const o = await call('POST', '/admin/offices', { name: 'مكتب جديد', slug: 'new-office', commission_rate: 8, owner: { name: 'نور', email: 'nour@kanon.com', password: 'Passw0rd!x', specialty: 'مدني', city: 'طنطا' } }, admin)
  assert.equal(o.s, 201)
  assert.equal((await call('POST', '/admin/offices', { name: 'x', slug: 'admin', owner: { name: 'نور', email: 'n2@kanon.com', password: 'Passw0rd!x' } }, admin)).s, 400)
  assert.equal((await call('POST', `/admin/offices/${o.j.id}/subscription`, { amount: 500, months: 2 }, admin)).s, 200)
  assert.equal((await call('POST', '/auth/login', { email: 'nour@kanon.com', password: 'Passw0rd!x', office: 'ahmed' })).s, 401) // wrong sub-domain
  assert.equal((await call('PATCH', `/admin/offices/${o.j.id}`, { status: 'suspended' }, admin)).s, 200)
  assert.equal((await call('POST', '/auth/login', { email: 'nour@kanon.com', password: 'Passw0rd!x' })).s, 403)
  assert.equal((await call('GET', '/public/lawyers?q=' + encodeURIComponent('نور'))).j.length, 0)
  const ov = (await call('GET', '/admin/overview', null, admin)).j
  assert.equal(ov.subscriptions_month, 500)
  assert.equal((await call('POST', '/public/complaints', { name: 'سارة', phone: '01011112222', body: 'مشكلة في الحجز', lawyer_id: 2 })).s, 201)
  const comp = (await call('GET', '/admin/complaints', null, admin)).j
  assert.equal((await call('PATCH', `/admin/complaints/${comp[0].id}`, { status: 'resolved', resolution: 'تم' }, admin)).s, 200)
})
