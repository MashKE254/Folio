import { useSyncExternalStore } from 'react'
import { getSnapshot, subscribe } from './store'
import { syncAndroidStatusBar } from '../native/mobile'

export type View =
  | { type: 'all' }
  | { type: 'clipboard' }
  | { type: 'folder'; id: string }
  | { type: 'tag'; tag: string }
  | { type: 'todos' }
  | { type: 'reminders' }
  | { type: 'locked' }
  | { type: 'trash' }

export type Screen = 'folders' | 'list' | 'editor'
export type SortBy = 'updated' | 'created' | 'title'
export type Theme = 'system' | 'light' | 'dark'
export type ListMode = 'list' | 'gallery'
export type DocFont = 'editorial' | 'sans' | 'mono'

type UIState = {
  view: View
  selected: string | null
  search: string
  screen: Screen
  autofocus: string | null
  sidebarOpen: boolean
  focusMode: boolean
  listMode: ListMode
  docFont: DocFont
  sortBy: SortBy
  theme: Theme
  cmdOpen: boolean
  syncOpen: boolean
  sidebarW: number
  listW: number
}

const getLS = <T extends string>(k: string, d: T): T => (localStorage.getItem(k) as T | null) || d
const getNum = (k: string, d: number) => {
  const n = Number(localStorage.getItem(k))
  return Number.isFinite(n) && n > 0 ? n : d
}

const savedTheme = getLS<Theme>('notes-theme', 'dark')
const savedSort = getLS<SortBy>('notes-sort', 'updated')
const savedListMode = getLS<ListMode>('notes-list-mode', 'list')
const savedFont = getLS<DocFont>('notes-doc-font', 'editorial')

let state: UIState = {
  view: { type: 'all' },
  selected: null,
  search: '',
  screen: 'list',
  autofocus: null,
  sidebarOpen: true,
  focusMode: false,
  listMode: savedListMode,
  docFont: savedFont,
  sortBy: savedSort,
  theme: savedTheme,
  cmdOpen: false,
  syncOpen: false,
  sidebarW: getNum('notes-sidebar-w', 244),
  listW: getNum('notes-list-w', 316),
}
const ls = new Set<() => void>()

export function applyTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', theme)
  localStorage.setItem('notes-theme', theme)
  syncAndroidStatusBar(theme)
}
applyTheme(savedTheme)

export function setUI(patch: Partial<UIState> | ((s: UIState) => Partial<UIState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...p }
  if (p.theme) applyTheme(p.theme)
  if (p.sortBy) localStorage.setItem('notes-sort', p.sortBy)
  if (p.listMode) localStorage.setItem('notes-list-mode', p.listMode)
  if (p.docFont) localStorage.setItem('notes-doc-font', p.docFont)
  if (p.sidebarW) localStorage.setItem('notes-sidebar-w', String(p.sidebarW))
  if (p.listW) localStorage.setItem('notes-list-w', String(p.listW))
  ls.forEach(l => l())
}
export const getUI = () => state

export function useUI() {
  return useSyncExternalStore(cb => { ls.add(cb); return () => { ls.delete(cb) } }, () => state)
}

export function useData() {
  return useSyncExternalStore(subscribe, getSnapshot)
}

export function useIsMobile() {
  return useSyncExternalStore(
    cb => { const mq = matchMedia('(max-width: 820px)'); mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb) },
    () => matchMedia('(max-width: 820px)').matches,
  )
}
