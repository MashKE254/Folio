import { useEffect, useState, useSyncExternalStore } from 'react'
import { Lock, Fingerprint, ShieldCheck, X, KeyRound, AlertCircle } from 'lucide-react'
import {
  setupVaultPassphrase, unlockVaultFromBiometricStorage, unlockVaultWithPassphrase, useVaultState,
} from '../data/crypto'
import { biometricLabel, isBiometricSupported, verifyBiometric } from '../native/biometrics'
import { showToast } from '../data/clipboard'

type PendingVaultReq = { resolve: (unlocked: boolean) => void } | null
let pendingReq: PendingVaultReq = null
const ls = new Set<() => void>()
const setReq = (r: PendingVaultReq) => { pendingReq = r; ls.forEach(l => l()) }

export function requestVaultUnlock(): Promise<boolean> {
  return new Promise(resolve => setReq({ resolve }))
}

export function VaultModal() {
  const req = useSyncExternalStore(cb => { ls.add(cb); return () => { ls.delete(cb) } }, () => pendingReq)
  const vault = useVaultState()
  const [pass, setPass] = useState('')
  const [confirm, setConfirm] = useState('')
  const [bioAvail, setBioAvail] = useState(false)
  const [useBio, setUseBio] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!req) return
    setPass('')
    setConfirm('')
    setErr(null)
    isBiometricSupported().then(ok => { setBioAvail(ok); setUseBio(ok) })
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [req])

  if (!req) return null

  const close = (ok: boolean) => {
    req.resolve(ok)
    setReq(null)
  }

  const handleBiometric = async () => {
    setBusy(true)
    setErr(null)
    try {
      const ok = await verifyBiometric('Unlock your Folio encrypted notes')
      if (!ok) { setErr(`${biometricLabel()} verification cancelled.`); return }
      const unlocked = await unlockVaultFromBiometricStorage()
      if (unlocked) {
        showToast('Vault unlocked')
        close(true)
      } else {
        setErr('Biometric key expired — unlock once with your passphrase.')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    if (!vault.configured) {
      if (pass.length < 6) { setErr('Passphrase must be at least 6 characters.'); return }
      if (pass !== confirm) { setErr('Passphrases do not match.'); return }
      setBusy(true)
      try {
        await setupVaultPassphrase(pass, bioAvail && useBio)
        showToast('Encrypted vault created')
        close(true)
      } catch (ex) {
        setErr((ex as Error).message)
      } finally {
        setBusy(false)
      }
    } else {
      setBusy(true)
      try {
        const ok = await unlockVaultWithPassphrase(pass, bioAvail && useBio)
        if (!ok) setErr('Incorrect vault passphrase.')
        else {
          showToast('Vault unlocked')
          close(true)
        }
      } finally {
        setBusy(false)
      }
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(false) }}>
      <form className="sync-modal" onSubmit={handleSubmit}>
        <div className="sync-head">
          <div className="sync-head-title">
            <span className="sync-orb st-signed-out"><Lock size={15} /></span>
            <div>
              <div className="dialog-title">{vault.configured ? 'Unlock Vault' : 'Create Vault Passphrase'}</div>
              <div className="sync-subtitle">AES-256-GCM end-to-end encrypted</div>
            </div>
          </div>
          <button type="button" className="icon-btn subtle" onClick={() => close(false)}><X size={16} /></button>
        </div>

        <div className="sync-body">
          {vault.configured && vault.biometricSaved && bioAvail && (
            <>
              <button type="button" className="btn-primary bio-btn" disabled={busy} onClick={handleBiometric}>
                <Fingerprint size={16} />
                <span>Unlock with {biometricLabel()}</span>
              </button>
              <div className="or-divider"><span>or use passphrase</span></div>
            </>
          )}

          {!vault.configured && (
            <div className="sync-hint">
              Locked notes are encrypted on your device before syncing to Supabase. Keep this passphrase safe — it cannot be recovered.
            </div>
          )}

          <div className="sync-field">
            <label><KeyRound size={11.5} /> Vault Passphrase</label>
            <input
              className="dialog-input"
              type="password"
              placeholder={vault.configured ? 'Enter vault passphrase' : 'Choose a strong passphrase (6+ chars)'}
              value={pass}
              onChange={e => setPass(e.target.value)}
              autoFocus={!vault.biometricSaved}
              required
            />
          </div>

          {!vault.configured && (
            <div className="sync-field">
              <label><ShieldCheck size={11.5} /> Confirm Passphrase</label>
              <input
                className="dialog-input"
                type="password"
                placeholder="Re-enter passphrase"
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                required
              />
            </div>
          )}

          {bioAvail && (!vault.biometricSaved || !vault.configured) && (
            <label className="bio-check">
              <input type="checkbox" checked={useBio} onChange={e => setUseBio(e.target.checked)} />
              <span>Enable quick unlock with {biometricLabel()} on this device</span>
            </label>
          )}

          {err && (
            <div className="sync-alert err">
              <AlertCircle size={14} />
              <span>{err}</span>
            </div>
          )}

          <div className="sync-btn-row">
            <button type="button" className="btn-ghost" onClick={() => close(false)}>Cancel</button>
            <button type="submit" className="btn-primary sync-grow" disabled={busy}>
              {busy ? 'Deriving key…' : vault.configured ? 'Unlock' : 'Create Vault'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
