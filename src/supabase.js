import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase env vars. Copy .env.example to .env and fill in your credentials.')
}

// A signed-in staff member's Portal session (same web address as the Portal) rides along on every request, so the staff dashboard
// can read what only staff may see. Public form visitors have no session and send nothing extra.
const staffFetch = (input, init = {}) => {
  let token = ''
  try { token = localStorage.getItem('nsh-app-token') || '' } catch (e) {}
  if (!token) return fetch(input, init)
  const headers = new Headers(init.headers || (typeof input !== 'string' ? input.headers : undefined))
  headers.set('x-app-token', token)
  return fetch(input, { ...init, headers })
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, { global: { fetch: staffFetch } })
