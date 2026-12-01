import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api, session } from './api.js'
import { ROLES, Err } from './ui.jsx'
import { Overview, Appointments, Clients, ClientDetail } from './pages/office1.jsx'
import { Cases, CaseDetail, Accounts, Team, Settings } from './pages/office2.jsx'
import { AdminOverview, Offices, Payments, Reviews, Complaints } from './pages/admin.jsx'

// office sub-domain (amir.kanon.com -> "amir"); set VITE_BASE_DOMAIN=kanon.com in production
const BASE = import.meta.env.VITE_BASE_DOMAIN
const host = location.hostname
const SUB = BASE && host.endsWith('.' + BASE) ? host.slice(0, -BASE.length - 1) : ''

function Login({ onLogin }) {
  const [f, setF] = useState({ email: '', password: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [office, setOffice] = useState(null)
  useEffect(() => { if (SUB && SUB !== 'admin') api('/public/office/' + SUB).then(setOffice).catch(() => {}) }, [])
  async function go(e) {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const r = await api('/auth/login', { method: 'POST', body: { ...f, office: SUB && SUB !== 'admin' ? SUB : undefined } })
      session.set(r.token); onLogin()
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <div className="login">
      <form className="card stack" onSubmit={go}>
        <h1>قانون</h1>
        <p className="muted">{office ? `لوحة تحكم ${office.name}` : 'تسجيل الدخول للوحة التحكم'}</p>
        <input className="in" type="email" required autoComplete="username" aria-label="البريد الإلكتروني" placeholder="البريد الإلكتروني" dir="ltr" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <input className="in" type="password" required autoComplete="current-password" aria-label="كلمة المرور" placeholder="كلمة المرور" dir="ltr" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} />
        <Err>{err}</Err>
        <button className="btn" disabled={busy}>{busy ? 'جاري الدخول…' : 'دخول'}</button>
      </form>
    </div>
  )
}

const MENU = {
  admin: [['/admin', 'نظرة عامة', true], ['/admin/offices', 'المكاتب'], ['/admin/payments', 'الاشتراكات والعمولات'], ['/admin/reviews', 'التقييمات'], ['/admin/complaints', 'الشكاوى']],
  owner: [['/office', 'الرئيسية', true], ['/office/appointments', 'المواعيد'], ['/office/clients', 'العملاء'], ['/office/cases', 'القضايا'], ['/office/accounts', 'الحسابات'], ['/office/team', 'الفريق'], ['/office/settings', 'ملفي والمواعيد']],
  lawyer: [['/office', 'الرئيسية', true], ['/office/appointments', 'المواعيد'], ['/office/clients', 'العملاء'], ['/office/cases', 'القضايا'], ['/office/accounts', 'الحسابات'], ['/office/settings', 'ملفي والمواعيد']],
  agent: [['/office', 'الرئيسية', true], ['/office/appointments', 'المواعيد'], ['/office/clients', 'العملاء'], ['/office/cases', 'القضايا'], ['/office/accounts', 'الحسابات']],
}

function Shell({ user, onLogout }) {
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])
  const admin = user.role === 'admin'
  const R = admin ? (
    <Routes>
      <Route path="/admin" element={<AdminOverview />} /><Route path="/admin/offices" element={<Offices />} /><Route path="/admin/payments" element={<Payments />} />
      <Route path="/admin/reviews" element={<Reviews />} /><Route path="/admin/complaints" element={<Complaints />} /><Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  ) : (
    <Routes>
      <Route path="/office" element={<Overview user={user} />} /><Route path="/office/appointments" element={<Appointments user={user} />} />
      <Route path="/office/clients" element={<Clients />} /><Route path="/office/clients/:id" element={<ClientDetail user={user} />} />
      <Route path="/office/cases" element={<Cases user={user} />} /><Route path="/office/cases/:id" element={<CaseDetail user={user} />} />
      <Route path="/office/accounts" element={<Accounts />} />
      {user.role === 'owner' && <Route path="/office/team" element={<Team />} />}
      {user.role !== 'agent' && <Route path="/office/settings" element={<Settings />} />}
      <Route path="*" element={<Navigate to="/office" replace />} />
    </Routes>
  )
  return (
    <>
      <div className="topbar"><b>قانون</b><button onClick={() => setOpen(!open)} aria-label="القائمة" aria-expanded={open}>☰</button></div>
      <div className="shell">
        <aside className={'side' + (open ? ' open' : '')}>
          <div className="brand">قانون</div>
          <div className="who">{user.name}<br />{ROLES[user.role]}{user.office_name ? ' · ' + user.office_name : ''}</div>
          {MENU[user.role].map(([to, label, end]) => <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>)}
          <button className="btn out" onClick={onLogout}>تسجيل الخروج</button>
        </aside>
        <main className="main">{R}</main>
      </div>
    </>
  )
}

export default function App() {
  const [user, setUser] = useState(undefined) // undefined = loading, null = signed out
  const load = () => (session.token ? api('/auth/me').then(setUser).catch(() => setUser(null)) : setUser(null))
  useEffect(() => { load(); const f = () => setUser(null); window.addEventListener('kanon-logout', f); return () => window.removeEventListener('kanon-logout', f) }, [])
  if (user === undefined) return <div className="main"><div className="skel" /></div>
  if (!user) return <Login onLogin={load} />
  return <Shell user={user} onLogout={() => { session.set(null); setUser(null) }} />
}
