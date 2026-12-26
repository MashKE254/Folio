import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Clipboard } from '@capacitor/clipboard'
import { LocalNotifications } from '@capacitor/local-notifications'
import { StatusBar, Style } from '@capacitor/status-bar'
import { getSnapshot, subscribe, toggleTodoDone, toggleTodoListItem } from '../data/store'
import { applyWidgetTaskToggle, extractTasksFromNote, type ExtractedTask } from '../data/tasks'
import { shortDate } from '../ui/format'
import type { Theme } from '../data/ui'

export type FolioIntentPayload = {
  action?: 'share' | 'new-note' | 'clip-inbox' | 'open-note' | 'open-clipboard' | 'open-todos' | 'sync-widget-toggles'
  title?: string
  text?: string
}

interface FolioNativeInterface {
  consumePendingIntent(): Promise<FolioIntentPayload>
  consumePendingTaskToggles(): Promise<{ toggles: string }>
  updateWidgets(opts: { payload: string }): Promise<void>
  addListener(
    eventName: 'folioIntent',
    listenerFunc: (payload: FolioIntentPayload) => void,
  ): Promise<PluginListenerHandle>
}

const FolioNative = registerPlugin<FolioNativeInterface>('FolioNative')

export const isAndroidNative = () => Capacitor.isNativePlatform()

export async function readMobileClipboard(): Promise<string> {
  const { value } = await Clipboard.read()
  return value || ''
}

export async function writeMobileClipboard(text: string): Promise<void> {
  await Clipboard.write({ string: text })
}

export async function syncAndroidStatusBar(theme: Theme) {
  if (!isAndroidNative()) return
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  try {
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    await StatusBar.setBackgroundColor({ color: dark ? '#111113' : '#f7f7f8' })
  } catch { /* ignore */ }
}

// Deterministic 31-bit integer ID from note UUID for Android LocalNotifications
function hashNotifId(noteId: string): number {
  let h = 0
  for (let i = 0; i < noteId.length; i++) {
    h = (h * 31 + noteId.charCodeAt(i)) | 0
  }
  return (Math.abs(h) % 2_000_000_000) + 1
}

let notifPermRequested = false
async function syncScheduledReminders() {
  if (!isAndroidNative()) return
  const now = Date.now()
  const snap = getSnapshot()
  const scheduled: { id: number; title: string; body: string; at: number; noteId?: string }[] = []

  for (const n of snap.notes) {
    if (!n.deletedAt && n.reminderAt && n.reminderAt > now + 3_000) {
      scheduled.push({
        id: hashNotifId('n:' + n.id),
        title: n.title || 'Folio Reminder',
        body: n.snippet || 'Tap to open your note in Folio.',
        at: n.reminderAt,
        noteId: n.id,
      })
    }
  }
  for (const r of snap.reminders) {
    if (!r.done && r.remindAt > now + 3_000) {
      scheduled.push({
        id: hashNotifId('r:' + r.id),
        title: r.title,
        body: r.notes || 'Reminder in Folio',
        at: r.remindAt,
      })
    }
  }
  if (!scheduled.length) return

  try {
    let perm = await LocalNotifications.checkPermissions()
    if (perm.display !== 'granted' && !notifPermRequested) {
      notifPermRequested = true
      perm = await LocalNotifications.requestPermissions()
    }
    if (perm.display !== 'granted') return

    const pending = await LocalNotifications.getPending()
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) })
    }

    await LocalNotifications.schedule({
      notifications: scheduled.slice(0, 40).map(item => ({
        id: item.id,
        title: item.title,
        body: item.body,
        schedule: { at: new Date(item.at) },
        extra: item.noteId ? { noteId: item.noteId } : {},
      })),
    })
  } catch { /* ignore */ }
}

let lastWidgetPayload = ''

async function flushWidgetTaskToggles() {
  if (!isAndroidNative()) return
  try {
    const { toggles } = await FolioNative.consumePendingTaskToggles()
    const list = JSON.parse(toggles || '[]') as { noteId: string; taskIndex: number; itemId?: string; checked: boolean }[]
    for (const item of list) {
      if (!item.noteId) continue
      if (item.noteId.startsWith('list:') && item.itemId) {
        toggleTodoListItem(item.noteId.slice(5), item.itemId, Boolean(item.checked))
      } else if (item.noteId.startsWith('todo:')) {
        toggleTodoDone(item.noteId.slice(5), Boolean(item.checked))
      } else if (typeof item.taskIndex === 'number') {
        await applyWidgetTaskToggle(item.noteId, item.taskIndex, Boolean(item.checked))
      }
    }
  } catch { /* ignore */ }
}

async function pushWidgetData() {
  if (!isAndroidNative()) return
  await flushWidgetTaskToggles()

  const snap = getSnapshot()
  const active = snap.notes
    .filter(n => !n.deletedAt)
    .sort((a, b) => {
      if (snap.widgetNoteId === a.id) return -1
      if (snap.widgetNoteId === b.id) return 1
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return b.updatedAt - a.updatedAt
    })
    .slice(0, 8)

  const allTasks: ExtractedTask[] = snap.todos
    .filter(t => !t.done)
    .slice(0, 6)
    .map(t => ({
      noteId: 'todo:' + t.id,
      noteTitle: 'To-Dos',
      index: 0,
      text: t.text,
      checked: t.done,
    }))
  const notesPayload = []

  for (const n of active) {
    let tasks: ExtractedTask[] = []
    if (!n.locked && (n.todos > 0 || n.id === snap.widgetNoteId)) {
      try {
        tasks = await extractTasksFromNote(n.id, n.title || 'Untitled')
      } catch { /* ignore */ }
    }
    for (const t of tasks) {
      if (!t.checked || n.id === snap.widgetNoteId) allTasks.push(t)
    }

    const lines = n.text.split('\n')
    const bodyWithoutTitle = lines.length > 1 ? lines.slice(1).join('\n').trim() : n.snippet
    notesPayload.push({
      id: n.id,
      title: n.title || 'New Note',
      snippet: n.locked ? 'Locked · End-to-end encrypted' : (n.snippet || ''),
      body: n.locked ? 'Locked · End-to-end encrypted' : bodyWithoutTitle.slice(0, 500),
      locked: n.locked,
      time: shortDate(n.updatedAt),
      tasks: tasks.slice(0, 6).map(t => ({ index: t.index, text: t.text, checked: t.checked })),
    })
  }

  // Sort global tasks: unchecked first
  allTasks.sort((a, b) => Number(a.checked) - Number(b.checked))

  const clipsPayload = [...snap.clips]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 4)
    .map(c => ({
      id: c.id,
      content: c.content,
      preview: c.content.replace(/\s+/g, ' ').slice(0, 120),
      kind: c.kind,
      device: c.device,
    }))

  const sortedLists = [...snap.todoLists].sort((a, b) => {
    if (snap.widgetListId === a.id) return -1
    if (snap.widgetListId === b.id) return 1
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    return b.updatedAt - a.updatedAt
  })

  const todoListsPayload = sortedLists.slice(0, 8).map(l => {
    const open = l.items.filter(i => !i.done)
    const done = l.items.filter(i => i.done)
    // Show unchecked items first, then completed items if space remains
    const ordered = [...open, ...done].slice(0, 6)
    return {
      id: l.id,
      title: l.title || 'Untitled List',
      doneCount: done.length,
      totalCount: l.items.length,
      items: ordered.map((it, idx) => ({ id: it.id, index: idx, text: it.text, checked: it.done })),
    }
  })

  const payload = JSON.stringify({
    widgetNoteId: snap.widgetNoteId || '',
    widgetListId: snap.widgetListId || '',
    todoLists: todoListsPayload,
    notes: notesPayload,
    tasks: allTasks.slice(0, 6),
    clips: clipsPayload,
  })

  if (payload === lastWidgetPayload) return
  lastWidgetPayload = payload
  FolioNative.updateWidgets({ payload }).catch(() => {})
}

export function initMobileBridge(handlers: {
  onNewNote: () => void
  onClipInbox: () => void
  onOpenClipboard: () => void
  onOpenTodos: () => void
  onResumeClipboard: () => void
  onShareText: (title: string | undefined, text: string) => void
  onOpenNote: (id: string) => void
  onHardwareBack: () => boolean
}): () => void {
  if (!isAndroidNative()) return () => {}

  const cleanups: (() => void)[] = []
  let disposed = false

  const handleIntent = (payload: FolioIntentPayload) => {
    if (!payload?.action) return
    if (payload.action === 'new-note') handlers.onNewNote()
    else if (payload.action === 'clip-inbox') handlers.onClipInbox()
    else if (payload.action === 'open-clipboard') handlers.onOpenClipboard()
    else if (payload.action === 'open-todos') handlers.onOpenTodos()
    else if (payload.action === 'open-note' && payload.title) handlers.onOpenNote(payload.title)
    else if (payload.action === 'sync-widget-toggles') flushWidgetTaskToggles()
    else if (payload.action === 'share' && payload.text) handlers.onShareText(payload.title, payload.text)
  }

  FolioNative.consumePendingIntent().then(p => { if (!disposed) handleIntent(p) }).catch(() => {})
  FolioNative.addListener('folioIntent', p => { if (!disposed) handleIntent(p) }).then(h => {
    if (disposed) h.remove()
    else cleanups.push(() => h.remove())
  }).catch(() => {})

  // Auto-capture newly copied phone clipboard & replay widget checkoffs when Folio becomes active
  CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      flushWidgetTaskToggles()
      handlers.onResumeClipboard()
    }
  }).then(h => {
    if (disposed) h.remove()
    else cleanups.push(() => h.remove())
  }).catch(() => {})

  // Hardware / swipe back navigation
  CapApp.addListener('backButton', () => {
    const handled = handlers.onHardwareBack()
    if (!handled) CapApp.minimizeApp()
  }).then(h => {
    if (disposed) h.remove()
    else cleanups.push(() => h.remove())
  }).catch(() => {})

  // Tapping a scheduled reminder notification opens that exact note
  LocalNotifications.addListener('localNotificationActionPerformed', ev => {
    const noteId = ev.notification.extra?.noteId as string | undefined
    if (noteId) handlers.onOpenNote(noteId)
  }).then(h => {
    if (disposed) h.remove()
    else cleanups.push(() => h.remove())
  }).catch(() => {})

  // Keep Android scheduled alarms AND Home-Screen Widgets synced whenever notes/clips update
  let timer: number | null = null
  const scheduleSync = () => {
    if (timer) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      syncScheduledReminders()
      pushWidgetData()
    }, 450)
  }
  scheduleSync()
  const unsubStore = subscribe(scheduleSync)
  cleanups.push(() => {
    if (timer) window.clearTimeout(timer)
    unsubStore()
  })

  return () => {
    disposed = true
    cleanups.forEach(fn => fn())
  }
}
