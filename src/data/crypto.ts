import { useSyncExternalStore } from 'react'
import { getSnapshot, indexDoc, indexReady } from './store'
import { toBase64, fromBase64 } from '../sync/encoding'
import { setSyncCryptoBridge, syncNow } from '../sync/engine'

const ENC_PREFIX = 'enc:v1:'
const VERIFIER_PLAIN = 'folio-vault-v1'
const PBKDF2_ITERS = 250_000
const BIO_KEY_STORAGE = 'folio-bio-wrapped-key'

const vaultMap = indexDoc.getMap<string>('vault')

export type VaultState = {
  configured: boolean
  unlocked: boolean
  biometricSaved: boolean
}

let activeKey: CryptoKey | null = null
let state: VaultState = {
  configured: false,
  unlocked: false,
  biometricSaved: Boolean(localStorage.getItem(BIO_KEY_STORAGE)),
}
const listeners = new Set<() => void>()

function refreshState() {
  const configured = Boolean(vaultMap.get('salt') && vaultMap.get('verifier'))
  state = {
    configured,
    unlocked: activeKey !== null,
    biometricSaved: Boolean(localStorage.getItem(BIO_KEY_STORAGE)),
  }
  listeners.forEach(l => l())
}

vaultMap.observe(refreshState)
indexReady.then(refreshState)

export const getVaultState = () => state
export const getVaultKey = () => activeKey
export function useVaultState() {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => state,
  )
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder()
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: PBKDF2_ITERS, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    true, // extractable so optional device biometric unlock can store raw key after OS check
    ['encrypt', 'decrypt'],
  )
}

export async function encryptBytes(plain: Uint8Array, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain as BufferSource))
  const combined = new Uint8Array(iv.length + ct.length)
  combined.set(iv, 0)
  combined.set(ct, iv.length)
  return ENC_PREFIX + toBase64(combined)
}

export async function decryptBytes(payload: string, key: CryptoKey): Promise<Uint8Array> {
  if (!payload.startsWith(ENC_PREFIX)) return fromBase64(payload)
  const combined = fromBase64(payload.slice(ENC_PREFIX.length))
  const iv = combined.subarray(0, 12)
  const ct = combined.subarray(12)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ct as BufferSource)
  return new Uint8Array(pt)
}

export const isEncryptedPayload = (payload: string) => payload.startsWith(ENC_PREFIX)

export async function setupVaultPassphrase(passphrase: string, enableBiometric = false): Promise<void> {
  if (passphrase.length < 6) throw new Error('Passphrase must be at least 6 characters.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await deriveKey(passphrase, salt)
  const verifier = await encryptBytes(new TextEncoder().encode(VERIFIER_PLAIN), key)
  indexDoc.transact(() => {
    vaultMap.set('salt', toBase64(salt))
    vaultMap.set('verifier', verifier)
  })
  activeKey = key
  if (enableBiometric) await saveBiometricKey(key)
  refreshState()
  syncNow()
}

export async function unlockVaultWithPassphrase(passphrase: string, enableBiometric = false): Promise<boolean> {
  const saltB64 = vaultMap.get('salt')
  const verifier = vaultMap.get('verifier')
  if (!saltB64 || !verifier) return false
  const key = await deriveKey(passphrase, fromBase64(saltB64))
  try {
    const plain = new TextDecoder().decode(await decryptBytes(verifier, key))
    if (plain !== VERIFIER_PLAIN) return false
    activeKey = key
    if (enableBiometric) await saveBiometricKey(key)
    refreshState()
    syncNow()
    return true
  } catch {
    return false
  }
}

export async function saveBiometricKey(key: CryptoKey) {
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key))
  localStorage.setItem(BIO_KEY_STORAGE, toBase64(raw))
  refreshState()
}

export function clearBiometricKey() {
  localStorage.removeItem(BIO_KEY_STORAGE)
  refreshState()
}

// Called only AFTER native OS biometric (Android BiometricPrompt / Windows Hello) verifies user presence
export async function unlockVaultFromBiometricStorage(): Promise<boolean> {
  const rawB64 = localStorage.getItem(BIO_KEY_STORAGE)
  const verifier = vaultMap.get('verifier')
  if (!rawB64 || !verifier) return false
  try {
    const raw = fromBase64(rawB64)
    const key = await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt'])
    const plain = new TextDecoder().decode(await decryptBytes(verifier, key))
    if (plain !== VERIFIER_PLAIN) return false
    activeKey = key
    refreshState()
    syncNow()
    return true
  } catch {
    return false
  }
}

export function lockVaultNow() {
  activeKey = null
  refreshState()
}

// Register encryption bridge with the Supabase CRDT sync engine
setSyncCryptoBridge({
  isDocLocked: docId => docId !== 'index' && Boolean(getSnapshot().byId.get(docId)?.locked),
  getKey: () => activeKey,
  encrypt: encryptBytes,
  decrypt: decryptBytes,
  isEncrypted: isEncryptedPayload,
})
