import React, { useState, useEffect } from 'react'

// The forms dashboard (the page at the site's front address) is for staff only. A public form link opens its own form and never
// reaches this. Signing in uses the same email and password as the Portal and the Volunteer Hub. The Portal and this site share one
// web address, so someone already signed in to the Portal is let straight through.
const TOKEN_KEY = 'nsh-app-token'
const URL_ = import.meta.env.VITE_SUPABASE_URL
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY

function readToken() { try { return localStorage.getItem(TOKEN_KEY) || '' } catch (e) { return '' } }

export default function AdminGate({ children }) {
  const [state, setState] = useState(readToken() ? 'checking' : 'login') // checking | login | ok
  const [email, setEmail] = useState('')
  const [pwd, setPwd] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  // A saved session only counts if the database still says it is valid.
  useEffect(() => {
    const token = readToken()
    if (!token) return
    let cancelled = false
    fetch(URL_ + '/rest/v1/rpc/has_valid_app_session', {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'x-app-token': token, 'Content-Type': 'application/json' },
      body: '{}',
    }).then(r => r.json()).then(valid => {
      if (cancelled) return
      if (valid === true) setState('ok')
      else { try { localStorage.removeItem(TOKEN_KEY) } catch (e) {} setState('login') }
    }).catch(() => { if (!cancelled) setState('login') })
    return () => { cancelled = true }
  }, [])

  async function submit(e) {
    e.preventDefault()
    if (!email.trim() || !pwd || busy) return
    setBusy(true); setErr('')
    try {
      const r = await fetch(URL_ + '/auth/v1/token?grant_type=password', {
        method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password: pwd }),
      })
      const data = await r.json()
      if (!r.ok) { setErr(r.status === 400 || r.status === 401 ? 'Wrong email or password.' : 'Something went wrong. Try again.'); setPwd(''); setBusy(false); return }
      const s = await fetch(URL_ + '/rest/v1/rpc/issue_app_session', {
        method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + data.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_user_agent: (navigator.userAgent || '').slice(0, 200) }),
      })
      const token = await s.json()
      if (!s.ok) { setErr('Something went wrong. Try again.'); setBusy(false); return }
      if (!token) { setErr('This account does not have access. Ask Haley.'); setPwd(''); setBusy(false); return }
      try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem('nsh-app-email', data.user?.email || '') } catch (e2) {}
      setState('ok')
    } catch (e3) {
      setErr('Network error. Try again.'); setBusy(false)
    }
  }

  if (state === 'ok') return children
  if (state === 'checking') return null
  const input = { width: '100%', padding: '10px 14px', border: '0.5px solid ' + (err ? '#e05050' : '#e0d8cc'), borderRadius: 8, fontSize: 14, boxSizing: 'border-box', marginBottom: 10, outline: 'none', textAlign: 'center' }
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#f7f3ec', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, fontFamily: "'Calibri','Segoe UI',sans-serif" }}>
      <form onSubmit={submit} style={{ background: '#fff', border: '0.5px solid #e8e0d5', borderRadius: 16, padding: '40px 36px', width: '100%', maxWidth: 360, boxShadow: '0 2px 16px rgba(0,0,0,0.06)', textAlign: 'center' }}>
        <div style={{ fontSize: 24, fontWeight: 700, color: '#2a2a2a', fontFamily: "'Cardo',serif", marginBottom: 8 }}>North Star House</div>
        <div style={{ fontSize: 13, color: '#888', marginBottom: 24 }}>Forms are for staff. Sign in with your Portal email and password.</div>
        <input autoFocus type="email" value={email} disabled={busy} autoComplete="username" placeholder="Email" onChange={e => { setEmail(e.target.value); setErr('') }} style={input} />
        <input type="password" value={pwd} disabled={busy} autoComplete="current-password" placeholder="Password" onChange={e => { setPwd(e.target.value); setErr('') }} style={{ ...input, marginBottom: err ? 6 : 16 }} />
        {err && <div style={{ fontSize: 12, color: '#e05050', marginBottom: 12 }}>{err}</div>}
        <button type="submit" disabled={busy || !pwd || !email.trim()} style={{ width: '100%', padding: 11, background: '#b5a185', color: '#fff', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy || !pwd || !email.trim() ? 0.6 : 1 }}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  )
}
