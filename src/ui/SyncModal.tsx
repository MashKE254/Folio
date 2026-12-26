import { useEffect, useState } from 'react'
import {
  Cloud, CloudOff, Check, Copy, RefreshCw, LogOut, X, KeyRound, Mail, Sparkles, AlertCircle, Settings2,
} from 'lucide-react'
import schemaSQL from '../../supabase/schema.sql?raw'
import { getSavedConfig, getSupabase, isEnvConfigured, saveSupabaseConfig } from '../sync/client'
import { syncNow, useSyncState } from '../sync/engine'
import { flushPendingUploads } from '../data/attachments'
import { setUI, useUI } from '../data/ui'
import { showToast } from '../data/clipboard'
import { shortDate } from './format'

type AuthMode = 'signin' | 'signup' | 'magic'

export function SyncModal() {
  const ui = useUI()
  const sync = useSyncState()
  const [editingCfg, setEditingCfg] = useState(false)
  const [url, setUrl] = useState('')
  const [anonKey, setAnonKey] = useState('')
  const [authMode, setAuthMode] = useState<AuthMode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [copiedSql, setCopiedSql] = useState(false)

  const cfg = getSavedConfig()
  const envLocked = isEnvConfigured()

  useEffect(() => {
    if (!ui.syncOpen) return
    const cur = getSavedConfig()
    setUrl(cur?.url ?? '')
    setAnonKey(cur?.anonKey ?? '')
    setEditingCfg(!cur)
    setMsg(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setUI({ syncOpen: false }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.syncOpen])

  if (!ui.syncOpen) return null

  const close = () => setUI({ syncOpen: false })

  const copySchema = async () => {
    try {
      await navigator.clipboard.writeText(schemaSQL)
      setCopiedSql(true)
      showToast('Copied Supabase SQL schema')
      setTimeout(() => setCopiedSql(false), 2000)
    } catch {
      showToast('Copy failed — see supabase/schema.sql')
    }
  }

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    if (!url.trim().startsWith('https://')) {
      setMsg({ kind: 'err', text: 'Project URL should start with https:// (e.g. https://xyz.supabase.co)' })
      return
    }
    if (anonKey.trim().length < 20) {
      setMsg({ kind: 'err', text: 'Paste the full anon / publishable key from Supabase Project Settings → API.' })
      return
    }
    saveSupabaseConfig({ url: url.trim(), anonKey: anonKey.trim() })
    setEditingCfg(false)
    showToast('Connected to Supabase project')
  }

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    const sb = getSupabase()
    if (!sb) return
    setBusy(true)
    setMsg(null)
    try {
      if (authMode === 'magic') {
        const { error } = await sb.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: window.location.origin },
        })
        if (error) setMsg({ kind: 'err', text: error.message })
        else setMsg({ kind: 'ok', text: 'Magic sign-in link sent — check your inbox.' })
      } else if (authMode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email: email.trim(), password })
        if (error) setMsg({ kind: 'err', text: error.message })
        else if (data.session) {
          showToast('Account created & syncing')
          close()
        } else {
          setMsg({ kind: 'ok', text: 'Account created! Check your email to confirm, then sign in.' })
        }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
        if (error) setMsg({ kind: 'err', text: error.message })
        else {
          showToast('Signed in — syncing notes')
          close()
        }
      }
    } finally {
      setBusy(false)
    }
  }

  const handleSyncNow = async () => {
    setBusy(true)
    try {
      await syncNow()
      await flushPendingUploads()
      showToast('Notes & attachments synced')
    } finally {
      setBusy(false)
    }
  }

  const handleSignOut = async () => {
    const sb = getSupabase()
    if (!sb) return
    setBusy(true)
    await sb.auth.signOut()
    setBusy(false)
    showToast('Signed out (local copy kept)')
  }

  const statusLabel: Record<typeof sync.status, string> = {
    local: 'Local Only',
    'signed-out': 'Not Signed In',
    connecting: 'Connecting…',
    syncing: 'Syncing…',
    synced: 'Live & Synced',
    offline: 'Offline (queued locally)',
    error: 'Sync Error',
  }

  return (
    <div className="dialog-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <div className="sync-modal">
        <div className="sync-head">
          <div className="sync-head-title">
            <span className={`sync-orb st-${sync.status}`}>
              {sync.status === 'offline' ? <CloudOff size={15} /> : <Cloud size={15} />}
            </span>
            <div>
              <div className="dialog-title">Cloud Sync</div>
              <div className="sync-subtitle">{statusLabel[sync.status]}</div>
            </div>
          </div>
          <button className="icon-btn subtle" onClick={close}><X size={16} /></button>
        </div>

        {sync.user && !editingCfg ? (
          <div className="sync-body">
            <div className="account-card">
              <div className="account-avatar">{(sync.user.email || 'U')[0].toUpperCase()}</div>
              <div className="account-meta">
                <div className="account-email">{sync.user.email}</div>
                <div className="account-sub">
                  {sync.lastSyncedAt ? `Last synced ${shortDate(sync.lastSyncedAt)}` : 'Connected via Supabase Realtime'}
                  {sync.pendingCount > 0 ? ` · ${sync.pendingCount} pending` : ''}
                </div>
              </div>
              <span className={`status-dot-pill st-${sync.status}`}>{sync.status === 'synced' ? 'Live' : sync.status}</span>
            </div>

            {sync.error && (
              <div className="sync-alert err">
                <AlertCircle size={14} />
                <span>{sync.error}</span>
              </div>
            )}

            <div className="sync-hint">
              Your notes merge automatically offline and stream live across Android and Windows using Yjs CRDTs.
            </div>

            <div className="sync-btn-row">
              <button className="btn-primary sync-grow" disabled={busy} onClick={handleSyncNow}>
                <RefreshCw size={13.5} className={busy ? 'spin' : ''} />
                <span>Sync Now</span>
              </button>
              <button className="btn-ghost" onClick={copySchema} title="Copy Supabase SQL schema">
                {copiedSql ? <Check size={13.5} /> : <Copy size={13.5} />}
                <span>SQL</span>
              </button>
              <button className="btn-ghost danger-text" disabled={busy} onClick={handleSignOut}>
                <LogOut size={13.5} />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : editingCfg || !cfg ? (
          <form className="sync-body" onSubmit={handleSaveConfig}>
            <div className="sync-step-card">
              <div className="step-row">
                <span className="step-num">1</span>
                <div className="step-copy">
                  <div className="step-title">Run SQL schema in Supabase</div>
                  <div className="step-sub">Creates CRDT sync tables, Realtime publication, and private attachments bucket.</div>
                </div>
                <button type="button" className="btn-ghost small" onClick={copySchema}>
                  {copiedSql ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
                </button>
              </div>
            </div>

            <div className="sync-field">
              <label>Supabase Project URL</label>
              <input
                className="dialog-input"
                placeholder="https://your-project.supabase.co"
                value={url}
                onChange={e => setUrl(e.target.value)}
                required
              />
            </div>

            <div className="sync-field">
              <label>Anon / Publishable Key</label>
              <input
                className="dialog-input"
                placeholder="eyJhbGciOiJIUzI1NiIs…"
                value={anonKey}
                onChange={e => setAnonKey(e.target.value)}
                required
              />
            </div>

            {msg && (
              <div className={`sync-alert ${msg.kind}`}>
                <AlertCircle size={14} />
                <span>{msg.text}</span>
              </div>
            )}

            <div className="sync-btn-row">
              {cfg && (
                <button type="button" className="btn-ghost" onClick={() => setEditingCfg(false)}>Back</button>
              )}
              <button type="submit" className="btn-primary sync-grow">
                <Sparkles size={13.5} />
                <span>Connect Supabase</span>
              </button>
            </div>
          </form>
        ) : (
          <form className="sync-body" onSubmit={handleAuth}>
            <div className="auth-tabs">
              <button type="button" className={authMode === 'signin' ? 'on' : ''} onClick={() => { setAuthMode('signin'); setMsg(null) }}>Sign In</button>
              <button type="button" className={authMode === 'signup' ? 'on' : ''} onClick={() => { setAuthMode('signup'); setMsg(null) }}>Create Account</button>
              <button type="button" className={authMode === 'magic' ? 'on' : ''} onClick={() => { setAuthMode('magic'); setMsg(null) }}>Magic Link</button>
            </div>

            <div className="sync-field">
              <label><Mail size={11.5} /> Email</label>
              <input
                className="dialog-input"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoFocus
              />
            </div>

            {authMode !== 'magic' && (
              <div className="sync-field">
                <label><KeyRound size={11.5} /> Password</label>
                <input
                  className="dialog-input"
                  type="password"
                  placeholder="••••••••"
                  minLength={6}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                />
              </div>
            )}

            {msg && (
              <div className={`sync-alert ${msg.kind}`}>
                <AlertCircle size={14} />
                <span>{msg.text}</span>
              </div>
            )}

            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Please wait…' : authMode === 'signin' ? 'Sign In & Sync' : authMode === 'signup' ? 'Create Account' : 'Send Magic Link'}
            </button>

            <div className="sync-sub-footer">
              <button type="button" className="link-muted" onClick={copySchema}>
                {copiedSql ? 'Copied SQL schema' : 'Copy SQL schema'}
              </button>
              {!envLocked && (
                <button type="button" className="link-muted" onClick={() => setEditingCfg(true)}>
                  <Settings2 size={12} /> Change project
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
