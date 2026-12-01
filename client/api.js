import { useEffect, useState } from 'react'

// dev: Vite proxies /api -> http://localhost:4000 ; production: set VITE_API_URL=https://api.kanon.com/api
const BASE = import.meta.env.VITE_API_URL || '/api'

export async function api(path, options = {}) {
  let res
  try {
    res = await fetch(BASE + path, {
      method: options.method || 'GET',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
  } catch { throw new Error('تعذر الاتصال بالخدمة') }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'حصل خطأ، جرّب تاني')
  return data
}

export function useApi(path) {
  const [state, setState] = useState({ loading: !!path, data: null, error: '' })
  useEffect(() => {
    if (!path) { setState({ loading: false, data: null, error: '' }); return }
    let active = true
    setState(s => ({ ...s, loading: true, error: '' }))
    api(path).then(data => active && setState({ loading: false, data, error: '' }))
      .catch(e => active && setState({ loading: false, data: null, error: e.message }))
    return () => { active = false }
  }, [path])
  return state
}
