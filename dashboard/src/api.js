import { useCallback, useEffect, useState } from 'react'

const BASE = import.meta.env.VITE_API_URL || '/api'
export const session = {
  get token() { return localStorage.getItem('kanon_token') },
  set(t) { t ? localStorage.setItem('kanon_token', t) : localStorage.removeItem('kanon_token') },
}

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {}
  if (session.token) headers.Authorization = 'Bearer ' + session.token
  if (body) headers['Content-Type'] = 'application/json'
  let res
  try { res = await fetch(BASE + path, { method, headers, body: form || (body && JSON.stringify(body)) }) }
  catch { throw new Error('تعذر الاتصال بالسيرفر') }
  const j = await res.json().catch(() => ({}))
  if (res.status === 401 && path !== '/auth/login') { session.set(null); window.dispatchEvent(new Event('kanon-logout')) }
  if (!res.ok) throw new Error(j.error || 'حصل خطأ')
  return j
}

/** GET hook. `reload()` refetches (call after a mutation). Pass null path to skip. */
export function useGet(path) {
  const [s, setS] = useState({ loading: !!path, data: null, error: '' })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return setS({ loading: false, data: null, error: '' })
    let live = true
    setS(p => ({ ...p, loading: true, error: '' }))
    api(path).then(data => live && setS({ loading: false, data, error: '' })).catch(e => live && setS({ loading: false, data: null, error: e.message }))
    return () => { live = false }
  }, [path, n])
  return { ...s, reload: useCallback(() => setN(x => x + 1), []) }
}

export async function download(id, name) {
  const res = await fetch(`${BASE}/office/documents/${id}/download`, { headers: { Authorization: 'Bearer ' + session.token } })
  if (!res.ok) throw new Error('تعذر تحميل الملف')
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click(); URL.revokeObjectURL(url)
}
