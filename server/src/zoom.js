import crypto from 'node:crypto'

let cached = { token: '', exp: 0 }
const configured = () => process.env.ZOOM_ACCOUNT_ID && process.env.ZOOM_CLIENT_ID && process.env.ZOOM_CLIENT_SECRET

async function token() {
  if (cached.exp > Date.now() + 30_000) return cached.token
  const basic = Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64')
  const r = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${process.env.ZOOM_ACCOUNT_ID}`, { method: 'POST', headers: { Authorization: `Basic ${basic}` } })
  if (!r.ok) throw new Error('Zoom auth failed')
  const j = await r.json()
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 }
  return cached.token
}

/** Creates a Zoom meeting. Without credentials returns a clearly-fake placeholder so dev flows still work. */
export async function createMeeting({ topic, startsAt, minutes }) {
  if (!configured()) return `https://zoom.us/j/dev-${crypto.randomBytes(4).toString('hex')}`
  try {
    const r = await fetch('https://api.zoom.us/v2/users/me/meetings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, type: 2, start_time: startsAt, duration: minutes, timezone: 'Africa/Cairo' }),
    })
    if (!r.ok) throw new Error(String(r.status))
    return (await r.json()).join_url
  } catch (e) { console.error('zoom:', e.message); return '' } // booking must not fail because Zoom is down; staff can retry from the dashboard
}
