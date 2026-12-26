import { useSyncExternalStore } from 'react'
import { addClip, getSnapshot, indexReady, subscribe } from './store'
import {
  currentDeviceName, isDesktopApp, readSystemClipboard, sendNativeNotification, writeSystemClipboard,
} from '../native/desktop'

// ---------- tiny toast feedback ----------
let toastMsg: string | null = null
let toastTimer: number | null = null
const toastLs = new Set<() => void>()

export function showToast(msg: string, ms = 2200) {
  toastMsg = msg
  toastLs.forEach(l => l())
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastMsg = null
    toastLs.forEach(l => l())
  }, ms)
}

export function useToast() {
  return useSyncExternalStore(cb => { toastLs.add(cb); return () => { toastLs.delete(cb) } }, () => toastMsg)
}

// ---------- auto-sync clipboard preference & feedback-loop guard ----------
const AUTO_CLIP_KEY = 'folio-auto-clipboard'
let autoClipEnabled = localStorage.getItem(AUTO_CLIP_KEY) !== '0'
const autoLs = new Set<() => void>()

export function setAutoClipboard(on: boolean) {
  autoClipEnabled = on
  localStorage.setItem(AUTO_CLIP_KEY, on ? '1' : '0')
  autoLs.forEach(l => l())
}
export function isAutoClipboard() { return autoClipEnabled }
export function useAutoClipboard() {
  return useSyncExternalStore(cb => { autoLs.add(cb); return () => { autoLs.delete(cb) } }, () => autoClipEnabled)
}

// Track the last text we wrote to or read from OS clipboard so we never echo our own sync writes
let lastHandledText = ''
let knownTopId: string | null = null
let initializedWatcher = false

export function handleIncomingOSClipboard(raw: string, silent = true) {
  if (!autoClipEnabled) return
  const trimmed = raw.trim()
  if (!trimmed || trimmed === lastHandledText) return
  lastHandledText = trimmed
  const { id, added } = addClip(trimmed, currentDeviceName())
  if (id) knownTopId = id
  if (added && !silent) showToast('Saved to Clipboard')
}

export async function captureClipboardNow(openClipboardView?: () => void, silent = false) {
  let clip = ''
  try {
    clip = (await readSystemClipboard()).trim()
  } catch {
    openClipboardView?.()
    if (!silent) showToast('Opened Clipboard — press Ctrl+V to add')
    return
  }

  if (!clip) {
    openClipboardView?.()
    if (!silent) showToast('Clipboard is empty')
    return
  }

  lastHandledText = clip
  const { id } = addClip(clip, currentDeviceName())
  if (id) knownTopId = id

  if (silent && isDesktopApp()) {
    sendNativeNotification('Saved to Clipboard', clip.slice(0, 120))
  } else {
    openClipboardView?.()
    showToast('Saved to Clipboard')
  }
}

export async function copyClipToOS(content: string) {
  lastHandledText = content.trim()
  const ok = await writeSystemClipboard(content)
  if (ok) showToast('Copied to clipboard')
  else showToast('Copy failed')
}

// Watch synced clips: whenever a NEW clip arrives from another device, write it to this device's OS clipboard!
export function initClipboardAutoSync(): () => void {
  if (initializedWatcher) return () => {}
  initializedWatcher = true

  indexReady.then(() => {
    const top = getSnapshot().clips[0]
    if (top) knownTopId = top.id
  })

  const unsub = subscribe(() => {
    const snap = getSnapshot()
    if (!snap.ready || !autoClipEnabled) return
    // Pick the newest clip by createdAt (even if another clip is pinned)
    let newest = snap.clips[0]
    for (const c of snap.clips) if (c.createdAt > (newest?.createdAt ?? 0)) newest = c
    if (!newest || newest.id === knownTopId) return
    knownTopId = newest.id

    const me = currentDeviceName()
    if (newest.device === me) return // Originated here
    if (Date.now() - newest.createdAt > 120_000) return // Don't overwrite clipboard with old history on startup

    lastHandledText = newest.content.trim()
    writeSystemClipboard(newest.content).then(ok => {
      if (ok && isDesktopApp()) {
        sendNativeNotification(`Clipboard synced from ${newest.device}`, newest.content.slice(0, 120))
      }
    })
  })

  // Also check clipboard gently when window/tab regains focus on Android/Web
  const onFocus = () => {
    if (!autoClipEnabled || isDesktopApp()) return // Desktop uses Rust background watcher
    readSystemClipboard().then(txt => { if (txt) handleIncomingOSClipboard(txt, true) }).catch(() => {})
  }
  window.addEventListener('focus', onFocus)

  return () => {
    initializedWatcher = false
    unsub()
    window.removeEventListener('focus', onFocus)
  }
}
