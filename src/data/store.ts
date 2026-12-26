import * as Y from 'yjs'
import { IndexeddbPersistence } from 'y-indexeddb'
import type { JSONContent } from '@tiptap/core'
import { deleteRemoteDoc, reencryptDocInCloud, registerSyncedDoc, unregisterSyncedDoc } from '../sync/engine'
import { uid } from './uid'

export type NoteMeta = {
  id: string
  title: string
  snippet: string
  text: string
  folderId: string | null
  tags: string[]
  links: string[]
  pinned: boolean
  locked: boolean
  color: string | null
  thumb: string | null
  todos: number
  reminderAt: number | null
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

export type Folder = {
  id: string
  name: string
  parentId: string | null
  createdAt: number
}

export type ClipKind = 'link' | 'code' | 'color' | 'email' | 'phone' | 'text'

export type ClipItem = {
  id: string
  content: string
  kind: ClipKind
  device: string
  pinned: boolean
  createdAt: number
}

export type TodoPriority = 'none' | 'high'

export type TodoItem = {
  id: string
  text: string
  done: boolean
  priority: TodoPriority
  dueAt: number | null
  createdAt: number
  completedAt: number | null
}

export type TodoListEntry = {
  id: string
  text: string
  done: boolean
}

export type TodoListCard = {
  id: string
  title: string
  color: string | null
  pinned: boolean
  items: TodoListEntry[]
  createdAt: number
  updatedAt: number
}

export type ReminderItem = {
  id: string
  title: string
  notes: string
  remindAt: number
  done: boolean
  createdAt: number
}

const TRASH_DAYS = 30
const BOOT_CACHE_KEY = 'folio-boot-snapshot-v1'

// ---------- index doc: notes + folders + clips + todoLists + reminders (small, always loaded) ----------
export const indexDoc = new Y.Doc()
const notesMap = indexDoc.getMap<Y.Map<unknown>>('notes')
const foldersMap = indexDoc.getMap<Y.Map<unknown>>('folders')
const clipsMap = indexDoc.getMap<Y.Map<unknown>>('clips')
const todosMap = indexDoc.getMap<Y.Map<unknown>>('todos')
const todoListsMap = indexDoc.getMap<Y.Map<unknown>>('todoLists')
const remindersMap = indexDoc.getMap<Y.Map<unknown>>('reminders')
const prefsMap = indexDoc.getMap<unknown>('prefs')
const indexPersistence = new IndexeddbPersistence('notes-index', indexDoc)
export const indexReady: Promise<unknown> = indexPersistence.whenSynced
registerSyncedDoc('index', indexDoc, indexReady)

// Initial content for notes created programmatically (persisted until applied by the editor).
const SEEDS_KEY = 'notes-pending-seeds'
function loadSeeds(): Record<string, JSONContent[]> {
  try { return JSON.parse(localStorage.getItem(SEEDS_KEY) || '{}') } catch { return {} }
}
function saveSeeds(map: Record<string, JSONContent[]>) {
  try { localStorage.setItem(SEEDS_KEY, JSON.stringify(map)) } catch {}
}
const seedCache: Record<string, JSONContent[]> = loadSeeds()
export const seeds = {
  get: (id: string) => seedCache[id],
  has: (id: string) => id in seedCache,
  set: (id: string, content: JSONContent[]) => { seedCache[id] = content; saveSeeds(seedCache) },
  delete: (id: string) => { if (id in seedCache) { delete seedCache[id]; saveSeeds(seedCache) } },
}

function toNote(id: string, m: Y.Map<unknown>): NoteMeta {
  const g = <T>(k: string, d: T) => (m.get(k) ?? d) as T
  return {
    id,
    title: g('title', ''),
    snippet: g('snippet', ''),
    text: g('text', ''),
    folderId: g<string | null>('folderId', null),
    tags: g<string[]>('tags', []),
    links: g<string[]>('links', []),
    pinned: g('pinned', false),
    locked: g('locked', false),
    color: g<string | null>('color', null),
    thumb: g<string | null>('thumb', null),
    todos: g('todos', 0),
    reminderAt: g<number | null>('reminderAt', null),
    createdAt: g('createdAt', 0),
    updatedAt: g('updatedAt', 0),
    deletedAt: g<number | null>('deletedAt', null),
  }
}

function toFolder(id: string, m: Y.Map<unknown>): Folder {
  return {
    id,
    name: (m.get('name') as string) ?? 'Folder',
    parentId: (m.get('parentId') as string | null) ?? null,
    createdAt: (m.get('createdAt') as number) ?? 0,
  }
}

function toClip(id: string, m: Y.Map<unknown>): ClipItem {
  return {
    id,
    content: (m.get('content') as string) ?? '',
    kind: ((m.get('kind') as ClipKind) ?? 'text'),
    device: (m.get('device') as string) ?? 'Device',
    pinned: Boolean(m.get('pinned')),
    createdAt: (m.get('createdAt') as number) ?? 0,
  }
}

function toTodo(id: string, m: Y.Map<unknown>): TodoItem {
  return {
    id,
    text: (m.get('text') as string) ?? '',
    done: Boolean(m.get('done')),
    priority: ((m.get('priority') as TodoPriority) ?? 'none'),
    dueAt: (m.get('dueAt') as number | null) ?? null,
    createdAt: (m.get('createdAt') as number) ?? 0,
    completedAt: (m.get('completedAt') as number | null) ?? null,
  }
}

function toTodoList(id: string, m: Y.Map<unknown>): TodoListCard {
  const rawItems = m.get('items')
  const items: TodoListEntry[] = Array.isArray(rawItems)
    ? rawItems.filter((x): x is TodoListEntry => Boolean(x && typeof x === 'object' && 'id' in x && 'text' in x))
    : []
  return {
    id,
    title: (m.get('title') as string) ?? '',
    color: (m.get('color') as string | null) ?? null,
    pinned: Boolean(m.get('pinned')),
    items,
    createdAt: (m.get('createdAt') as number) ?? 0,
    updatedAt: (m.get('updatedAt') as number) ?? 0,
  }
}

function toReminder(id: string, m: Y.Map<unknown>): ReminderItem {
  return {
    id,
    title: (m.get('title') as string) ?? '',
    notes: (m.get('notes') as string) ?? '',
    remindAt: (m.get('remindAt') as number) ?? 0,
    done: Boolean(m.get('done')),
    createdAt: (m.get('createdAt') as number) ?? 0,
  }
}

// ---------- reactive snapshot with 0ms synchronous boot cache ----------
export type Snapshot = {
  ready: boolean
  notes: NoteMeta[]
  byId: Map<string, NoteMeta>
  folders: Folder[]
  tags: { tag: string; count: number }[]
  clips: ClipItem[]
  todos: TodoItem[]
  todoLists: TodoListCard[]
  reminders: ReminderItem[]
  widgetNoteId: string | null
  widgetListId: string | null
}

function makeSnapshot(
  notes: NoteMeta[],
  folders: Folder[],
  clips: ClipItem[],
  todos: TodoItem[],
  todoLists: TodoListCard[],
  reminders: ReminderItem[],
  widgetNoteId: string | null,
  widgetListId: string | null,
  ready: boolean,
): Snapshot {
  folders.sort((a, b) => a.name.localeCompare(b.name))
  clips.sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.createdAt - a.createdAt))
  todos.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1
    if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1
    return b.createdAt - a.createdAt
  })
  todoLists.sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt))
  reminders.sort((a, b) => (a.done !== b.done ? (a.done ? 1 : -1) : a.remindAt - b.remindAt))
  const tagCounts = new Map<string, number>()
  for (const n of notes) if (!n.deletedAt) for (const t of n.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
  const tags = [...tagCounts].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag))
  return {
    ready, notes, byId: new Map(notes.map(n => [n.id, n])), folders, tags, clips, todos, todoLists,
    reminders, widgetNoteId, widgetListId,
  }
}

function loadBootSnapshot(): Snapshot {
  try {
    const raw = localStorage.getItem(BOOT_CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as {
        notes?: NoteMeta[]
        folders?: Folder[]
        clips?: ClipItem[]
        todos?: TodoItem[]
        todoLists?: TodoListCard[]
        reminders?: ReminderItem[]
        widgetNoteId?: string | null
        widgetListId?: string | null
      }
      if (Array.isArray(parsed.notes) && Array.isArray(parsed.folders)) {
        return makeSnapshot(
          parsed.notes,
          parsed.folders,
          parsed.clips ?? [],
          parsed.todos ?? [],
          parsed.todoLists ?? [],
          parsed.reminders ?? [],
          parsed.widgetNoteId ?? null,
          parsed.widgetListId ?? null,
          false,
        )
      }
    }
  } catch { /* ignore */ }
  return makeSnapshot([], [], [], [], [], [], null, null, false)
}

function persistBootSnapshot(s: Snapshot) {
  try {
    localStorage.setItem(BOOT_CACHE_KEY, JSON.stringify({
      notes: s.notes.map(n => ({ ...n, text: n.text.slice(0, 300) })),
      folders: s.folders,
      clips: s.clips.slice(0, 60),
      todos: s.todos.slice(0, 100),
      todoLists: s.todoLists.slice(0, 60),
      reminders: s.reminders.slice(0, 80),
      widgetNoteId: s.widgetNoteId,
      widgetListId: s.widgetListId,
    }))
  } catch { /* ignore quota */ }
}

let isHydrated = false
let snapshot: Snapshot = loadBootSnapshot()
const listeners = new Set<() => void>()

function build(): Snapshot {
  const notes: NoteMeta[] = []
  notesMap.forEach((m, id) => notes.push(toNote(id, m)))
  const folders: Folder[] = []
  foldersMap.forEach((m, id) => folders.push(toFolder(id, m)))
  const clips: ClipItem[] = []
  clipsMap.forEach((m, id) => { const c = toClip(id, m); if (c.content) clips.push(c) })
  const todos: TodoItem[] = []
  todosMap.forEach((m, id) => { const t = toTodo(id, m); if (t.text) todos.push(t) })
  const todoLists: TodoListCard[] = []
  todoListsMap.forEach((m, id) => todoLists.push(toTodoList(id, m)))
  const reminders: ReminderItem[] = []
  remindersMap.forEach((m, id) => { const r = toReminder(id, m); if (r.title) reminders.push(r) })
  const widgetNoteId = (prefsMap.get('widgetNoteId') as string | null) ?? null
  const widgetListId = (prefsMap.get('widgetListId') as string | null) ?? null
  return makeSnapshot(notes, folders, clips, todos, todoLists, reminders, widgetNoteId, widgetListId, isHydrated)
}

let scheduled = false
function emit() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    if (!isHydrated && notesMap.size === 0 && foldersMap.size === 0 && clipsMap.size === 0 && todosMap.size === 0 && todoListsMap.size === 0 && remindersMap.size === 0) return
    snapshot = build()
    if (isHydrated) persistBootSnapshot(snapshot)
    listeners.forEach(l => l())
  })
}
notesMap.observeDeep(emit)
foldersMap.observeDeep(emit)
clipsMap.observeDeep(emit)
todosMap.observeDeep(emit)
todoListsMap.observeDeep(emit)
remindersMap.observeDeep(emit)
prefsMap.observe(emit)
indexReady.then(() => {
  isHydrated = true
  // Migrate any legacy flat todos into a pinned "Today" checklist card once
  if (todoListsMap.size === 0 && todosMap.size > 0) {
    const migrated: TodoListEntry[] = []
    todosMap.forEach((m, id) => {
      const txt = (m.get('text') as string) ?? ''
      if (txt) migrated.push({ id, text: txt, done: Boolean(m.get('done')) })
    })
    if (migrated.length > 0) {
      const lid = createTodoList('Today', migrated, null, true)
      if (!prefsMap.get('widgetListId')) prefsMap.set('widgetListId', lid)
      indexDoc.transact(() => { for (const k of [...todosMap.keys()]) todosMap.delete(k) })
    }
  }
  snapshot = build()
  persistBootSnapshot(snapshot)
  listeners.forEach(l => l())
  purgeTrash()
})

export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const getSnapshot = () => snapshot

// ---------- smart clipboard type detection & actions ----------
export function detectClipKind(raw: string): ClipKind {
  const s = raw.trim()
  if (/^https?:\/\/\S+$/i.test(s) || /^www\.\S+\.\S+$/i.test(s)) return 'link'
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return 'email'
  if (/^(\+?\d[\d\s\-().]{6,18}\d)$/.test(s)) return 'phone'
  if (/^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([^)]+\)|hsla?\([^)]+\))$/i.test(s)) return 'color'
  if (
    s.includes('\n') && (
      /[{};=>]/.test(s)
      || /^\s*(import |export |const |let |var |function |def |class |select |create |npm |git |curl |docker )/im.test(s)
      || (s.startsWith('{') && s.endsWith('}'))
      || (s.startsWith('[') && s.endsWith(']'))
    )
  ) {
    return 'code'
  }
  return 'text'
}

export function addClip(content: string, device: string): { id: string; added: boolean } {
  const trimmed = content.trim()
  if (!trimmed) return { id: '', added: false }

  // Dedupe: if identical content already exists, bump it to top instead of duplicating
  for (const existing of snapshot.clips) {
    if (existing.content === trimmed) {
      const m = clipsMap.get(existing.id)
      if (m) {
        indexDoc.transact(() => {
          m.set('createdAt', Date.now())
          m.set('device', device)
        })
      }
      return { id: existing.id, added: false }
    }
  }

  const id = uid()
  const m = new Y.Map<unknown>()
  indexDoc.transact(() => {
    clipsMap.set(id, m)
    m.set('content', trimmed.slice(0, 12000))
    m.set('kind', detectClipKind(trimmed))
    m.set('device', device)
    m.set('pinned', false)
    m.set('createdAt', Date.now())
  })

  // Keep unpinned history tidy (cap at 120 items)
  const unpinned = snapshot.clips.filter(c => !c.pinned)
  if (unpinned.length > 120) {
    indexDoc.transact(() => {
      for (const old of unpinned.slice(120)) clipsMap.delete(old.id)
    })
  }

  return { id, added: true }
}

export function toggleClipPin(id: string) {
  const m = clipsMap.get(id)
  if (m) m.set('pinned', !m.get('pinned'))
}

export function deleteClip(id: string) {
  clipsMap.delete(id)
}

export function clearUnpinnedClips() {
  indexDoc.transact(() => {
    for (const c of snapshot.clips) if (!c.pinned) clipsMap.delete(c.id)
  })
}

// ---------- standalone to-dos actions ----------
export function createTodo(text: string, priority: TodoPriority = 'none', dueAt: number | null = null): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  const id = uid()
  const m = new Y.Map<unknown>()
  indexDoc.transact(() => {
    todosMap.set(id, m)
    m.set('text', trimmed)
    m.set('done', false)
    m.set('priority', priority)
    m.set('dueAt', dueAt)
    m.set('createdAt', Date.now())
    m.set('completedAt', null)
  })
  return id
}

export function toggleTodoDone(id: string, force?: boolean) {
  const m = todosMap.get(id)
  if (!m) return
  const next = force ?? !Boolean(m.get('done'))
  indexDoc.transact(() => {
    m.set('done', next)
    m.set('completedAt', next ? Date.now() : null)
  })
}

export function toggleTodoPriority(id: string) {
  const m = todosMap.get(id)
  if (!m) return
  m.set('priority', m.get('priority') === 'high' ? 'none' : 'high')
}

export function setTodoDue(id: string, dueAt: number | null) {
  todosMap.get(id)?.set('dueAt', dueAt)
}

export function deleteTodo(id: string) {
  todosMap.delete(id)
}

export function clearCompletedTodos() {
  indexDoc.transact(() => {
    for (const t of snapshot.todos) if (t.done) todosMap.delete(t.id)
  })
}

// ---------- Google Keep–style multi-list checklist cards ----------
export function createTodoList(
  title = 'New List',
  items: TodoListEntry[] = [],
  color: string | null = null,
  pinned = false,
): string {
  const id = uid()
  const m = new Y.Map<unknown>()
  const now = Date.now()
  indexDoc.transact(() => {
    todoListsMap.set(id, m)
    m.set('title', title)
    m.set('color', color)
    m.set('pinned', pinned)
    m.set('items', items)
    m.set('createdAt', now)
    m.set('updatedAt', now)
  })
  return id
}

export function renameTodoList(listId: string, title: string) {
  const m = todoListsMap.get(listId)
  if (!m) return
  indexDoc.transact(() => {
    m.set('title', title)
    m.set('updatedAt', Date.now())
  })
}

export function setTodoListColor(listId: string, color: string | null) {
  const m = todoListsMap.get(listId)
  if (m) m.set('color', color)
}

export function toggleTodoListPin(listId: string) {
  const m = todoListsMap.get(listId)
  if (m) m.set('pinned', !Boolean(m.get('pinned')))
}

export function setWidgetList(listId: string | null) {
  prefsMap.set('widgetListId', listId)
}

function mutateListItems(listId: string, fn: (items: TodoListEntry[]) => TodoListEntry[]) {
  const m = todoListsMap.get(listId)
  if (!m) return
  const cur = (Array.isArray(m.get('items')) ? (m.get('items') as TodoListEntry[]) : []).map(x => ({ ...x }))
  const next = fn(cur)
  indexDoc.transact(() => {
    m.set('items', next)
    m.set('updatedAt', Date.now())
  })
}

export function addTodoListItem(listId: string, text: string) {
  const trimmed = text.trim()
  if (!trimmed) return
  mutateListItems(listId, items => [...items, { id: uid(), text: trimmed, done: false }])
}

export function toggleTodoListItem(listId: string, itemId: string, force?: boolean) {
  mutateListItems(listId, items =>
    items.map(it => (it.id === itemId ? { ...it, done: force ?? !it.done } : it)),
  )
}

export function updateTodoListItemText(listId: string, itemId: string, text: string) {
  mutateListItems(listId, items =>
    items.map(it => (it.id === itemId ? { ...it, text } : it)),
  )
}

export function deleteTodoListItem(listId: string, itemId: string) {
  mutateListItems(listId, items => items.filter(it => it.id !== itemId))
}

export function uncheckAllTodoListItems(listId: string) {
  mutateListItems(listId, items => items.map(it => ({ ...it, done: false })))
}

export function clearDoneTodoListItems(listId: string) {
  mutateListItems(listId, items => items.filter(it => !it.done))
}

export function deleteTodoList(listId: string) {
  indexDoc.transact(() => {
    todoListsMap.delete(listId)
    if (prefsMap.get('widgetListId') === listId) prefsMap.set('widgetListId', null)
  })
}

// ---------- standalone reminders actions ----------
export function createReminder(title: string, remindAt: number, notes = ''): string {
  const trimmed = title.trim()
  if (!trimmed) return ''
  const id = uid()
  const m = new Y.Map<unknown>()
  indexDoc.transact(() => {
    remindersMap.set(id, m)
    m.set('title', trimmed)
    m.set('notes', notes.trim())
    m.set('remindAt', remindAt)
    m.set('done', false)
    m.set('createdAt', Date.now())
  })
  return id
}

export function toggleReminderDone(id: string) {
  const m = remindersMap.get(id)
  if (m) m.set('done', !Boolean(m.get('done')))
}

export function snoozeReminder(id: string, nextAt: number) {
  const m = remindersMap.get(id)
  if (!m) return
  indexDoc.transact(() => {
    m.set('remindAt', nextAt)
    m.set('done', false)
  })
}

export function deleteReminder(id: string) {
  remindersMap.delete(id)
}

export function clearCompletedReminders() {
  indexDoc.transact(() => {
    for (const r of snapshot.reminders) if (r.done) remindersMap.delete(r.id)
  })
}

// ---------- note actions ----------
export function createNote(folderId: string | null = null): string {
  const id = uid()
  const m = new Y.Map<unknown>()
  const now = Date.now()
  indexDoc.transact(() => {
    notesMap.set(id, m)
    m.set('folderId', folderId)
    m.set('createdAt', now)
    m.set('updatedAt', now)
  })
  return id
}

export function updateNote(id: string, patch: Partial<Omit<NoteMeta, 'id'>>, touch = false) {
  const m = notesMap.get(id)
  if (!m) return
  indexDoc.transact(() => {
    for (const [k, v] of Object.entries(patch)) {
      const cur = m.get(k)
      if (JSON.stringify(cur) !== JSON.stringify(v)) m.set(k, v)
    }
    if (touch) m.set('updatedAt', Date.now())
  })
}

export const togglePin = (id: string) => updateNote(id, { pinned: !snapshot.byId.get(id)?.pinned })
export const setWidgetNote = (id: string | null) => { prefsMap.set('widgetNoteId', id) }
export const setColor = (id: string, color: string | null) => updateNote(id, { color })
export const setReminder = (id: string, reminderAt: number | null) => updateNote(id, { reminderAt })
export const moveNote = (id: string, folderId: string | null) => updateNote(id, { folderId })
export async function setNoteLocked(id: string, locked: boolean) {
  if (locked) {
    updateNote(id, { locked: true, snippet: '', text: '', tags: [], links: [], thumb: null }, true)
  } else {
    updateNote(id, { locked: false }, true)
  }
  getNoteDoc(id)
  await reencryptDocInCloud(id)
}
export const trashNote = (id: string) => updateNote(id, { deletedAt: Date.now(), pinned: false })
export const restoreNote = (id: string) => {
  const n = snapshot.byId.get(id)
  const folderOk = !n?.folderId || foldersMap.has(n.folderId)
  updateNote(id, { deletedAt: null, ...(folderOk ? {} : { folderId: null }) })
}

export function deleteForever(id: string) {
  notesMap.delete(id)
  unregisterSyncedDoc(id)
  deleteRemoteDoc(id)
  const open = noteDocs.get(id)
  if (open) { open.persistence.clearData(); open.doc.destroy(); noteDocs.delete(id) }
  else new IndexeddbPersistence('note-' + id, new Y.Doc()).clearData()
}

export function emptyTrash() {
  for (const n of snapshot.notes) if (n.deletedAt) deleteForever(n.id)
}

function purgeTrash() {
  const cutoff = Date.now() - TRASH_DAYS * 864e5
  for (const n of snapshot.notes) if (n.deletedAt && n.deletedAt < cutoff) deleteForever(n.id)
}

export function discardIfEmpty(id: string) {
  const n = snapshot.byId.get(id)
  if (n && !n.deletedAt && !n.text.trim() && !n.thumb && n.todos === 0 && !n.locked && !seeds.has(id)) deleteForever(id)
}

// ---------- folder actions ----------
export function createFolder(name: string, parentId: string | null = null): string {
  const id = uid()
  const m = new Y.Map<unknown>()
  indexDoc.transact(() => {
    foldersMap.set(id, m)
    m.set('name', name)
    m.set('parentId', parentId)
    m.set('createdAt', Date.now())
  })
  return id
}

export function renameFolder(id: string, name: string) {
  foldersMap.get(id)?.set('name', name)
}

export function folderDescendants(id: string): string[] {
  const out = [id]
  for (const f of snapshot.folders) if (f.parentId === id) out.push(...folderDescendants(f.id))
  return out
}

export function deleteFolder(id: string) {
  const ids = new Set(folderDescendants(id))
  indexDoc.transact(() => {
    for (const n of snapshot.notes) if (n.folderId && ids.has(n.folderId) && !n.deletedAt) trashNote(n.id)
    for (const f of ids) foldersMap.delete(f)
  })
}

// ---------- per-note content docs (loaded on demand) ----------
type OpenDoc = { doc: Y.Doc; persistence: IndexeddbPersistence; ready: Promise<unknown> }
const noteDocs = new Map<string, OpenDoc>()

export function getNoteDoc(id: string): OpenDoc {
  let d = noteDocs.get(id)
  if (!d) {
    const doc = new Y.Doc({ guid: id })
    const persistence = new IndexeddbPersistence('note-' + id, doc)
    d = { doc, persistence, ready: persistence.whenSynced }
    noteDocs.set(id, d)
    registerSyncedDoc(id, doc, d.ready)
  }
  return d
}
