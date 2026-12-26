import { createStore, get, set, del, keys } from 'idb-keyval'
import { getSupabase } from '../sync/client'
import { getSyncState, onSyncSignedIn } from '../sync/engine'
import { uid } from './uid'

// Attachments (images, files) are stored locally in IndexedDB first for instant rendering,
// and mirrored transparently to Supabase private Storage bucket `attachments/<userId>/<attId>`.
const blobStore = createStore('notes-attachments', 'blobs')
const pendingStore = createStore('notes-attachments-queue', 'pending')
const urls = new Map<string, string>()
const inflightDownloads = new Map<string, Promise<AttachmentRecord | undefined>>()

export type AttachmentRecord = { blob: Blob; name: string; type: string; size: number }

async function uploadOne(id: string, rec?: AttachmentRecord): Promise<boolean> {
  const sb = getSupabase()
  const user = getSyncState().user
  if (!sb || !user || !navigator.onLine) return false
  const record = rec ?? await get<AttachmentRecord>(id, blobStore)
  if (!record) {
    await del(id, pendingStore)
    return true
  }
  const path = `${user.id}/${id}`
  const { error } = await sb.storage.from('attachments').upload(path, record.blob, {
    contentType: record.type || 'application/octet-stream',
    upsert: true,
  })
  if (error) return false
  await del(id, pendingStore)
  return true
}

export async function flushPendingUploads() {
  const sb = getSupabase()
  const user = getSyncState().user
  if (!sb || !user || !navigator.onLine) return
  const ids = await keys<string>(pendingStore)
  for (const id of ids) {
    await uploadOne(id)
  }
}

onSyncSignedIn(() => { flushPendingUploads() })

export async function saveAttachment(file: Blob, name = 'file'): Promise<string> {
  const id = uid()
  const rec: AttachmentRecord = {
    blob: file,
    name: (file as File).name || name,
    type: file.type,
    size: file.size,
  }
  await set(id, rec, blobStore)
  await set(id, true, pendingStore)
  // Upload asynchronously without blocking the editor
  uploadOne(id, rec)
  return id
}

async function downloadFromCloud(id: string): Promise<AttachmentRecord | undefined> {
  const sb = getSupabase()
  const user = getSyncState().user
  if (!sb || !user || !navigator.onLine) return undefined

  const existing = inflightDownloads.get(id)
  if (existing) return existing

  const task = (async () => {
    const path = `${user.id}/${id}`
    const { data, error } = await sb.storage.from('attachments').download(path)
    if (error || !data) return undefined
    const rec: AttachmentRecord = {
      blob: data,
      name: id,
      type: data.type || 'application/octet-stream',
      size: data.size,
    }
    await set(id, rec, blobStore)
    return rec
  })().finally(() => inflightDownloads.delete(id))

  inflightDownloads.set(id, task)
  return task
}

export async function getAttachment(id: string): Promise<AttachmentRecord | undefined> {
  const local = await get<AttachmentRecord>(id, blobStore)
  if (local) return local
  return downloadFromCloud(id)
}

export async function attachmentURL(id: string): Promise<string | null> {
  const cached = urls.get(id)
  if (cached) return cached
  const rec = await getAttachment(id)
  if (!rec) return null
  const url = URL.createObjectURL(rec.blob)
  urls.set(id, url)
  return url
}

export async function deleteAttachment(id: string) {
  const u = urls.get(id)
  if (u) URL.revokeObjectURL(u)
  urls.delete(id)
  await del(id, blobStore)
  await del(id, pendingStore)
  const sb = getSupabase()
  const user = getSyncState().user
  if (sb && user && navigator.onLine) {
    sb.storage.from('attachments').remove([`${user.id}/${id}`])
  }
}

export function formatBytes(n: number) {
  if (n < 1024) return n + ' B'
  if (n < 1024 ** 2) return (n / 1024).toFixed(0) + ' KB'
  return (n / 1024 ** 2).toFixed(1) + ' MB'
}
