import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'

const CFG_KEY = 'folio-supabase-cfg'

export type SupabaseConfig = {
  url: string
  anonKey: string
}

export function getSavedConfig(): SupabaseConfig | null {
  const envUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
  if (envUrl && envKey) return { url: envUrl, anonKey: envKey }
  try {
    const raw = localStorage.getItem(CFG_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SupabaseConfig>
    if (parsed.url?.trim() && parsed.anonKey?.trim()) {
      return { url: parsed.url.trim(), anonKey: parsed.anonKey.trim() }
    }
  } catch { /* ignore */ }
  return null
}

export function isEnvConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL?.trim() && import.meta.env.VITE_SUPABASE_ANON_KEY?.trim())
}

let client: SupabaseClient | null = null
let currentCfg: SupabaseConfig | null = null
const clientListeners = new Set<() => void>()

export function getSupabase(): SupabaseClient | null {
  const cfg = getSavedConfig()
  if (!cfg) {
    client = null
    currentCfg = null
    return null
  }
  if (!client || currentCfg?.url !== cfg.url || currentCfg?.anonKey !== cfg.anonKey) {
    currentCfg = cfg
    client = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  }
  return client
}

export function saveSupabaseConfig(cfg: SupabaseConfig | null) {
  if (!cfg) localStorage.removeItem(CFG_KEY)
  else localStorage.setItem(CFG_KEY, JSON.stringify({ url: cfg.url.trim().replace(/\/$/, ''), anonKey: cfg.anonKey.trim() }))
  client = null
  currentCfg = null
  getSupabase()
  clientListeners.forEach(l => l())
}

export function onClientChange(fn: () => void) {
  clientListeners.add(fn)
  return () => { clientListeners.delete(fn) }
}

export type { SupabaseClient, User }
