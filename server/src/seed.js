import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import { db } from './db.js'
import { addStaff } from './routes/office.js'

if (process.env.NODE_ENV === 'production') { console.error('seed is for development only'); process.exit(1) }
if (db.prepare('SELECT COUNT(*) n FROM users').get().n) { console.log('database already has data — delete the db file to re-seed'); process.exit(0) }

const adminPass = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url')
const demoPass = process.env.DEMO_PASSWORD || crypto.randomBytes(6).toString('base64url')
db.prepare(`INSERT INTO users (name,email,password_hash,role) VALUES ('مدير المنصة',?,?,'admin')`).run(process.env.ADMIN_EMAIL || 'admin@kanon.com', bcrypt.hashSync(adminPass, 10))

const demo = [
  ['مكتب أحمد حسن', 'ahmed', 'أحمد حسن', 'ahmed@kanon.com', 'جنائي', 'القاهرة', 'شارع التحرير، وسط البلد، القاهرة', 'محامٍ متخصص في القضايا الجنائية والاستئناف منذ أكثر من 12 عامًا.', 600, 450],
  ['مكتب سارة محمود', 'sara', 'سارة محمود', 'sara@kanon.com', 'أحوال شخصية', 'الإسكندرية', 'شارع فؤاد، الإسكندرية', 'خبيرة في قضايا الأسرة والنفقة والحضانة والطلاق والوصاية.', 550, 400],
  ['مكتب مريم عبد الله', 'mariam', 'مريم عبد الله', 'mariam@kanon.com', 'شركات', 'القاهرة', 'حي المال والأعمال، القاهرة الجديدة', 'استشارات تأسيس الشركات والعقود وحوكمة الأعمال والاستثمار.', 700, 500],
  ['مكتب خالد إبراهيم', 'khaled', 'خالد إبراهيم', 'khaled@kanon.com', 'عقارات', 'الجيزة', 'ميدان لبنان، المهندسين، الجيزة', 'متخصص في العقارات والتسجيل والتشريعات العمرانية والنزاعات العقارية.', 650, 450],
]
for (const [oname, slug, name, email, specialty, city, address, bio, po, pn] of demo) {
  const oid = db.prepare('INSERT INTO offices (name,slug) VALUES (?,?)').run(oname, slug).lastInsertRowid
  const uid = addStaff(oid, { name, email, password: demoPass, specialty, city }, 'owner')
  db.prepare('UPDATE lawyer_profiles SET address=?,bio=?,price_office=?,price_online=? WHERE user_id=?').run(address, bio, po, pn, uid)
}
// one agent + one extra lawyer + sample case for the first office
addStaff(1, { name: 'منى السيد', email: 'mona@kanon.com', password: demoPass }, 'agent')
addStaff(1, { name: 'عمر فتحي', email: 'omar@kanon.com', password: demoPass, specialty: 'مدني', city: 'القاهرة' }, 'lawyer')
const cid = db.prepare(`INSERT INTO clients (office_id,name,phone) VALUES (1,'محمد سعيد','01012345678')`).run().lastInsertRowid
db.prepare(`INSERT INTO cases (office_id,client_id,lawyer_id,title,case_number,court,type,fee_total,next_step,next_step_date) VALUES (1,?,2,'جنحة تبديد','1234 لسنة 2026','محكمة جنح القاهرة','جنائي',20000,'جلسة مرافعة',date('now','+7 day'))`).run(cid)
db.prepare(`INSERT INTO payments (office_id,client_id,case_id,kind,amount,method,created_by) VALUES (1,?,1,'case_fee',8000,'cash',1)`).run(cid)

console.log(`seeded.\n  admin : ${process.env.ADMIN_EMAIL || 'admin@kanon.com'} / ${adminPass}\n  offices (owner emails ahmed|sara|mariam|khaled @kanon.com), agent mona@kanon.com, lawyer omar@kanon.com\n  demo password: ${demoPass}`)
