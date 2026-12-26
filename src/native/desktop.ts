import { isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager'
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { getSnapshot } from '../data/store'
import { isAndroidNative, readMobileClipboard, writeMobileClipboard } from './mobile'

export const isDesktopApp = () => isTauri()

export function currentDeviceName(): string {
  if (isTauri()) return 'Windows'
  if (isAndroidNative()) return 'Android'
  return /android/i.test(navigator.userAgent) ? 'Android' : 'Web'
}

export async function readSystemClipboard(): Promise<string> {
  if (isTauri()) {
    try {
      return (await readText()) || ''
    } catch {
      return ''
    }
  }
  if (isAndroidNative()) {
    try {
      return await readMobileClipboard()
    } catch {
      return ''
    }
  }
  return await navigator.clipboard.readText()
}

export async function writeSystemClipboard(text: string): Promise<boolean> {
  try {
    if (isTauri()) {
      await writeText(text)
      return true
    }
    if (isAndroidNative()) {
      await writeMobileClipboard(text)
      return true
    }
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export async function sendNativeNotification(title: string, body: string) {
  if (isTauri()) {
    try {
      let ok = await isPermissionGranted()
      if (!ok) ok = (await requestPermission()) === 'granted'
      if (ok) sendNotification({ title, body })
    } catch { /* ignore */ }
    return
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    new Notification(title, { body })
  }
}

export function initDesktopBridge(handlers: {
  onNewNote: () => void
  onClipInbox: () => void
  onClipboardChanged: (text: string) => void
}): () => void {
  if (!isTauri()) return () => {}
  const unsubs: (() => void)[] = []
  let disposed = false

  listen('folio://new-note', () => handlers.onNewNote()).then(u => {
    if (disposed) u()
    else unsubs.push(u)
  })
  listen('folio://clip-inbox', () => handlers.onClipInbox()).then(u => {
    if (disposed) u()
    else unsubs.push(u)
  })
  listen<string>('folio://clipboard-changed', ev => {
    if (typeof ev.payload === 'string') handlers.onClipboardChanged(ev.payload)
  }).then(u => {
    if (disposed) u()
    else unsubs.push(u)
  })

  return () => {
    disposed = true
    unsubs.forEach(u => u())
  }
}

// ---------- Reminder scheduler (fires native Windows / browser notifications when due) ----------
const FIRED_KEY = 'folio-fired-reminders'
function loadFired(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(FIRED_KEY) || '{}') } catch { return {} }
}
function saveFired(map: Record<string, number>) {
  try { localStorage.setItem(FIRED_KEY, JSON.stringify(map)) } catch {}
}

export function startReminderWatcher(onNotifyToast?: (msg: string) => void): () => void {
  const check = () => {
    const now = Date.now()
    const fired = loadFired()
    let dirty = false
    const snap = getSnapshot()
    for (const n of snap.notes) {
      if (n.deletedAt || !n.reminderAt) continue
      if (n.reminderAt <= now && now - n.reminderAt < 12 * 3600_000) {
        if (fired[n.id] === n.reminderAt) continue
        fired[n.id] = n.reminderAt
        dirty = true
        const title = n.title || 'Note Reminder'
        const body = n.snippet || 'Open Folio to view your note.'
        sendNativeNotification(`Reminder: ${title}`, body)
        onNotifyToast?.(`Reminder: ${title}`)
      }
    }
    for (const r of snap.reminders) {
      if (r.done || !r.remindAt) continue
      if (r.remindAt <= now && now - r.remindAt < 12 * 3600_000) {
        const key = 'rem:' + r.id
        if (fired[key] === r.remindAt) continue
        fired[key] = r.remindAt
        dirty = true
        sendNativeNotification(`Reminder: ${r.title}`, r.notes || 'Scheduled reminder in Folio')
        onNotifyToast?.(`Reminder: ${r.title}`)
      }
    }
    if (dirty) saveFired(fired)
  }

  check()
  const id = window.setInterval(check, 15_000)
  return () => window.clearInterval(id)
}
