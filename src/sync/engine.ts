import * as Y from 'yjs'
import { useSyncExternalStore } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { uid } from '../data/uid'
import { getSupabase, onClientChange, type SupabaseClient, type User } from './client'
import { toBase64, fromBase64 } from './encoding'

export { toBase64, fromBase64 }

// Optional encryption hooks registered by the vault crypto layer (keeps engine decoupled)
type CryptoBridge = {
  isDocLocked: (docId: string) => boolean
  getKey: () => CryptoKey | null
  encrypt: (bytes: Uint8Array, key: CryptoKey) => Promise<string>
  decrypt: (payload: string, key: CryptoKey) => Promise<Uint8Array>
  isEncrypted: (payload: string) => boolean
}
let cryptoBridge: CryptoBridge | null = null
export function setSyncCryptoBridge(bridge: CryptoBridge) {
  cryptoBridge = bridge
}

export type SyncStatus =
  | 'local'      // No Supabase project configured yet
  | 'signed-out' // Configured, waiting for user to sign in
  | 'connecting' // Pulling initial state / opening Realtime
  | 'syncing'    // Pushing local changes
  | 'synced'     // Live and up to date
  | 'offline'    // Browser offline; changes queued locally
  | 'error'      // Auth/schema/network error

export type SyncState = {
  status: SyncStatus
  user: User | null
  lastSyncedAt: number | null
  pendingCount: number
  error: string | null
}

const CLIENT_ID = uid()
const REMOTE_ORIGIN = Symbol('supabase-remote')
const COMPACT_THRESHOLD = 35
const FLUSH_DEBOUNCE_MS = 240

// ---------- Reactive sync state ----------
let state: SyncState = {
  status: 'local',
  user: null,
  lastSyncedAt: null,
  pendingCount: 0,
  error: null,
}
const stateListeners = new Set<() => void>()
function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch }
  stateListeners.forEach(l => l())
}
export const getSyncState = () => state
export function useSyncState() {
  return useSyncExternalStore(
    cb => { stateListeners.add(cb); return () => { stateListeners.delete(cb) } },
    () => state,
  )
}

// ---------- Active synced docs registry ----------
type TrackedDoc = {
  docId: string
  doc: Y.Doc
  ready: Promise<unknown>
  queue: Uint8Array[]
  flushTimer: number | null
  lastKnownUpdateId: number
  updateCountSinceCompact: number
  syncedOnce: boolean
  onUpdate: (update: Uint8Array, origin: unknown) => void
}

const tracked = new Map<string, TrackedDoc>()
let channel: RealtimeChannel | null = null
let authUnsub: (() => void) | null = null
let activeClient: SupabaseClient | null = null
let activeUser: User | null = null
const onReadyHooks = new Set<() => void>()

export function onSyncSignedIn(fn: () => void) {
  onReadyHooks.add(fn)
  return () => { onReadyHooks.delete(fn) }
}

function recountPending() {
  let total = 0
  for (const t of tracked.values()) total += t.queue.length
  setState({ pendingCount: total })
}

export function registerSyncedDoc(docId: string, doc: Y.Doc, ready: Promise<unknown>) {
  if (tracked.has(docId)) return
  const entry: TrackedDoc = {
    docId,
    doc,
    ready,
    queue: [],
    flushTimer: null,
    lastKnownUpdateId: 0,
    updateCountSinceCompact: 0,
    syncedOnce: false,
    onUpdate: (update, origin) => {
      if (origin === REMOTE_ORIGIN) return
      if (!activeUser) return
      entry.queue.push(update)
      recountPending()
      scheduleFlush(entry)
    },
  }
  doc.on('update', entry.onUpdate)
  tracked.set(docId, entry)
  if (activeClient && activeUser) {
    pullAndMerge(entry)
  }
}

export function unregisterSyncedDoc(docId: string) {
  const entry = tracked.get(docId)
  if (!entry) return
  if (entry.flushTimer) window.clearTimeout(entry.flushTimer)
  entry.doc.off('update', entry.onUpdate)
  tracked.delete(docId)
  recountPending()
}

function scheduleFlush(entry: TrackedDoc) {
  if (entry.flushTimer) window.clearTimeout(entry.flushTimer)
  entry.flushTimer = window.setTimeout(() => {
    entry.flushTimer = null
    flushDoc(entry)
  }, FLUSH_DEBOUNCE_MS)
}

async function encodePayload(docId: string, bytes: Uint8Array): Promise<string | null> {
  if (cryptoBridge?.isDocLocked(docId)) {
    const key = cryptoBridge.getKey()
    if (!key) return null // Cannot push encrypted doc while vault is locked
    return cryptoBridge.encrypt(bytes, key)
  }
  return toBase64(bytes)
}

async function decodePayload(payload: string): Promise<Uint8Array | null> {
  if (cryptoBridge?.isEncrypted(payload)) {
    const key = cryptoBridge.getKey()
    if (!key) return null // Vault locked — wait until unlocked
    try {
      return await cryptoBridge.decrypt(payload, key)
    } catch {
      return null
    }
  }
  return fromBase64(payload)
}

async function flushDoc(entry: TrackedDoc) {
  const sb = activeClient
  const user = activeUser
  if (!sb || !user || entry.queue.length === 0) return
  if (cryptoBridge?.isDocLocked(entry.docId) && !cryptoBridge.getKey()) return
  if (!navigator.onLine) {
    setState({ status: 'offline' })
    return
  }

  const batch = entry.queue.splice(0, entry.queue.length)
  recountPending()
  setState({ status: 'syncing', error: null })

  const merged = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch)
  const encoded = await encodePayload(entry.docId, merged)
  if (!encoded) {
    entry.queue.unshift(merged)
    recountPending()
    return
  }

  const { data, error } = await sb
    .from('yjs_updates')
    .insert({
      user_id: user.id,
      doc_id: entry.docId,
      client_id: CLIENT_ID,
      payload: encoded,
    })
    .select('id')
    .single()

  if (error) {
    // Re-queue at front so nothing is ever lost
    entry.queue.unshift(merged)
    recountPending()
    setState({
      status: navigator.onLine ? 'error' : 'offline',
      error: error.message,
    })
    return
  }

  if (data?.id) {
    entry.lastKnownUpdateId = Math.max(entry.lastKnownUpdateId, data.id)
    entry.updateCountSinceCompact++
  }

  setState({
    status: state.pendingCount > 0 ? 'syncing' : 'synced',
    lastSyncedAt: Date.now(),
    error: null,
  })

  if (entry.updateCountSinceCompact >= COMPACT_THRESHOLD) {
    compactDoc(entry)
  }
}

async function compactDoc(entry: TrackedDoc, force = false) {
  const sb = activeClient
  const user = activeUser
  if (!sb || !user) return
  if (!force && entry.lastKnownUpdateId === 0) return
  const upToId = entry.lastKnownUpdateId
  const fullState = Y.encodeStateAsUpdate(entry.doc)
  const encoded = await encodePayload(entry.docId, fullState)
  if (!encoded) return

  const { error } = await sb.from('yjs_docs').upsert({
    user_id: user.id,
    doc_id: entry.docId,
    snapshot: encoded,
    last_update_id: upToId,
    updated_at: new Date().toISOString(),
  })
  if (error) return

  entry.updateCountSinceCompact = 0
  let delQ = sb.from('yjs_updates').delete().eq('user_id', user.id).eq('doc_id', entry.docId)
  if (!force && upToId > 0) delQ = delQ.lte('id', upToId)
  await delQ
}

export async function reencryptDocInCloud(docId: string) {
  const entry = tracked.get(docId)
  if (!entry) return
  await entry.ready
  await compactDoc(entry, true)
}

async function pullAndMerge(entry: TrackedDoc) {
  const sb = activeClient
  const user = activeUser
  if (!sb || !user) return
  if (cryptoBridge?.isDocLocked(entry.docId) && !cryptoBridge.getKey()) return
  if (!navigator.onLine) {
    setState({ status: 'offline' })
    return
  }

  await entry.ready
  setState({ status: 'syncing', error: null })

  // 1. Fetch compacted snapshot
  const { data: snapRow, error: snapErr } = await sb
    .from('yjs_docs')
    .select('snapshot, last_update_id')
    .eq('user_id', user.id)
    .eq('doc_id', entry.docId)
    .maybeSingle()

  if (snapErr) {
    setState({ status: 'error', error: snapErr.message })
    return
  }

  const lastSnapId = snapRow?.last_update_id ?? 0

  // 2. Fetch incremental updates after snapshot
  const { data: updates, error: updErr } = await sb
    .from('yjs_updates')
    .select('id, payload')
    .eq('user_id', user.id)
    .eq('doc_id', entry.docId)
    .gt('id', lastSnapId)
    .order('id', { ascending: true })

  if (updErr) {
    setState({ status: 'error', error: updErr.message })
    return
  }

  // 3. Reconstruct remote state vector in a shadow doc to compute exact local offline diff
  const remoteShadow = new Y.Doc()
  const incoming: Uint8Array[] = []
  if (snapRow?.snapshot) {
    const dec = await decodePayload(snapRow.snapshot)
    if (!dec) { remoteShadow.destroy(); return }
    incoming.push(dec)
  }
  let maxId = lastSnapId
  for (const row of updates ?? []) {
    const dec = await decodePayload(row.payload)
    if (!dec) { remoteShadow.destroy(); return }
    incoming.push(dec)
    if (row.id > maxId) maxId = row.id
  }

  if (incoming.length > 0) {
    const mergedRemote = incoming.length === 1 ? incoming[0] : Y.mergeUpdates(incoming)
    Y.applyUpdate(remoteShadow, mergedRemote)
    Y.applyUpdate(entry.doc, mergedRemote, REMOTE_ORIGIN)
  }

  entry.lastKnownUpdateId = Math.max(entry.lastKnownUpdateId, maxId)
  entry.updateCountSinceCompact = updates?.length ?? 0
  entry.syncedOnce = true

  // 4. Push any offline local edits that remote doesn't have yet
  const remoteSV = Y.encodeStateVector(remoteShadow)
  remoteShadow.destroy()
  const localDiff = Y.encodeStateAsUpdate(entry.doc, remoteSV)
  // An empty Yjs update is <= 2 bytes ([0, 0])
  if (localDiff.byteLength > 2) {
    entry.queue.push(localDiff)
    recountPending()
    await flushDoc(entry)
  } else if (entry.queue.length > 0) {
    await flushDoc(entry)
  } else {
    setState({ status: 'synced', lastSyncedAt: Date.now(), error: null })
  }

  if (entry.updateCountSinceCompact >= COMPACT_THRESHOLD) {
    compactDoc(entry)
  }
}

function teardownChannel() {
  if (channel && activeClient) {
    activeClient.removeChannel(channel)
  }
  channel = null
}

function startRealtime(sb: SupabaseClient, user: User) {
  teardownChannel()
  channel = sb
    .channel(`folio-yjs-${user.id}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'yjs_updates',
        filter: `user_id=eq.${user.id}`,
      },
      async payload => {
        const row = payload.new as { id?: number; doc_id?: string; client_id?: string; payload?: string }
        if (!row?.doc_id || !row?.payload || row.client_id === CLIENT_ID) return
        const entry = tracked.get(row.doc_id)
        if (!entry) return
        try {
          const bytes = await decodePayload(row.payload)
          if (!bytes) return
          Y.applyUpdate(entry.doc, bytes, REMOTE_ORIGIN)
          if (row.id) entry.lastKnownUpdateId = Math.max(entry.lastKnownUpdateId, row.id)
          setState({ lastSyncedAt: Date.now(), status: 'synced' })
        } catch (err) {
          console.error('Failed to apply remote Yjs update', err)
        }
      },
    )
    .subscribe(status => {
      if (status === 'SUBSCRIBED') {
        setState({ status: state.pendingCount > 0 ? 'syncing' : 'synced', error: null })
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setState({ status: navigator.onLine ? 'error' : 'offline', error: 'Realtime disconnected' })
      }
    })
}

async function handleSession(sb: SupabaseClient, user: User | null) {
  activeUser = user
  if (!user) {
    teardownChannel()
    setState({ status: 'signed-out', user: null, error: null })
    return
  }

  setState({ status: 'connecting', user, error: null })
  startRealtime(sb, user)
  await Promise.all([...tracked.values()].map(pullAndMerge))
  onReadyHooks.forEach(fn => fn())
}

export async function syncNow() {
  if (!activeClient || !activeUser) return
  await Promise.all([...tracked.values()].map(pullAndMerge))
  onReadyHooks.forEach(fn => fn())
}

export async function deleteRemoteDoc(docId: string) {
  if (!activeClient || !activeUser) return
  await Promise.all([
    activeClient.from('yjs_docs').delete().eq('user_id', activeUser.id).eq('doc_id', docId),
    activeClient.from('yjs_updates').delete().eq('user_id', activeUser.id).eq('doc_id', docId),
  ])
}

let initialized = false

function bootClient() {
  authUnsub?.()
  authUnsub = null
  teardownChannel()
  activeUser = null

  const sb = getSupabase()
  activeClient = sb
  if (!sb) {
    setState({ status: 'local', user: null, error: null })
    return
  }

  setState({ status: 'connecting', error: null })
  sb.auth.getSession().then(({ data }) => {
    handleSession(sb, data.session?.user ?? null)
  })

  const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
    const nextUser = session?.user ?? null
    if (nextUser?.id !== activeUser?.id) {
      handleSession(sb, nextUser)
    }
  })
  authUnsub = () => sub.subscription.unsubscribe()
}

export function initSyncEngine() {
  if (initialized) return
  initialized = true
  bootClient()
  onClientChange(bootClient)

  window.addEventListener('online', () => {
    if (activeClient && activeUser) {
      startRealtime(activeClient, activeUser)
      syncNow()
    }
  })
  window.addEventListener('offline', () => {
    if (activeUser) setState({ status: 'offline' })
  })
}
