import { Link, Route, Routes } from 'react-router-dom'
import Home from './Home.jsx'
import Lawyer from './Lawyer.jsx'

export default function App() {
  return (
    <>
      <header className="nav">
        <Link to="/" className="logo">قانون</Link>
        <nav><Link to="/">ابحث عن محامي</Link><a href={import.meta.env.VITE_DASHBOARD_URL || 'http://localhost:5174'}>دخول المحامين</a></nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/lawyer/:id" element={<Lawyer />} />
          <Route path="*" element={<div className="wrap"><p>الصفحة غير موجودة</p></div>} />
        </Routes>
      </main>
    </>
  )
}
