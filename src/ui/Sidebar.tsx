import { useMemo, useState } from 'react'
import {
  Layers, Folder as FolderIcon, FolderPlus, CheckCircle2, Bell, Trash2, ChevronRight,
  MoreHorizontal, Pencil, ClipboardList, ClipboardPaste, PanelLeftClose, Sun, Moon, Monitor, Hash,
  Search, Plus, Lock, LockOpen, Download,
} from 'lucide-react'
import {
  createFolder, deleteFolder, folderDescendants, renameFolder, type Folder,
} from '../data/store'
import { lockVaultNow, useVaultState } from '../data/crypto'
import { exportAllNotesMarkdown } from '../data/export'
import { showToast } from '../data/clipboard'
import { setUI, useData, useIsMobile, useUI, type Theme, type View } from '../data/ui'
import { useSyncState } from '../sync/engine'
import { openMenu, openMenuAt, type MenuItem } from './Menu'
import { askConfirm, askInput } from './Dialog'

function sameView(a: View, b: View) {
  if (a.type !== b.type) return false
  if (a.type === 'folder' && b.type === 'folder') return a.id === b.id
  if (a.type === 'tag' && b.type === 'tag') return a.tag === b.tag
  return true
}

function BrandMark() {
  return (
    <svg className="brand-mark" width="20" height="20" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="currentColor" fillOpacity="0.1" />
      <path d="M10.5 7.5h7.8l5.2 5.2v11.8a1.5 1.5 0 0 1-1.5 1.5H10.5A1.5 1.5 0 0 1 9 24.5V9a1.5 1.5 0 0 1 1.5-1.5z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M18.2 7.5V13h5.3" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M12.5 16.5h7M12.5 20.2h4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.6" />
    </svg>
  )
}

export function Sidebar({ onNewNote, onPasteInbox }: { onNewNote: () => void; onPasteInbox: () => void }) {
  const ui = useUI()
  const data = useData()
  const mobile = useIsMobile()
  const sync = useSyncState()
  const vault = useVaultState()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const syncText: Record<typeof sync.status, string> = {
    local: 'Local',
    'signed-out': 'Sign in',
    connecting: 'Connecting',
    syncing: 'Syncing',
    synced: 'Synced',
    offline: 'Offline',
    error: 'Sync err',
  }

  const activeNotes = useMemo(() => data.notes.filter(n => !n.deletedAt), [data.notes])
  const trashCount = data.notes.length - activeNotes.length
  const todoCount = useMemo(
    () => data.todoLists.reduce((sum, l) => sum + l.items.filter(i => !i.done).length, 0)
      + activeNotes.reduce((sum, n) => sum + n.todos, 0),
    [data.todoLists, activeNotes],
  )
  const reminderCount = useMemo(
    () => data.reminders.filter(r => !r.done).length + activeNotes.filter(n => n.reminderAt !== null).length,
    [data.reminders, activeNotes],
  )
  const lockedCount = useMemo(() => activeNotes.filter(n => n.locked).length, [activeNotes])

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const f of data.folders) {
      const desc = new Set(folderDescendants(f.id))
      map.set(f.id, activeNotes.filter(n => n.folderId && desc.has(n.folderId)).length)
    }
    return map
  }, [data.folders, activeNotes])

  const selectView = (view: View) => {
    setUI({ view, search: '', ...(mobile ? { screen: 'list' } : {}) })
  }

  const promptNewFolder = async (parentId: string | null = null) => {
    const name = await askInput({
      title: parentId ? 'New Subfolder' : 'New Folder',
      placeholder: 'e.g. Journal, Architecture, Reading',
      confirmLabel: 'Create Folder',
    })
    if (!name) return
    const id = createFolder(name, parentId)
    if (parentId) setExpanded(e => ({ ...e, [parentId]: true }))
    selectView({ type: 'folder', id })
  }

  const folderMenu = (f: Folder): MenuItem[] => [
    { label: 'New Subfolder', icon: FolderPlus, onClick: () => promptNewFolder(f.id) },
    {
      label: 'Rename',
      icon: Pencil,
      onClick: async () => {
        const name = await askInput({ title: 'Rename Folder', initial: f.name, confirmLabel: 'Rename' })
        if (name) renameFolder(f.id, name)
      },
    },
    { sep: true },
    {
      label: 'Delete Folder',
      icon: Trash2,
      danger: true,
      onClick: async () => {
        if (await askConfirm({
          title: `Delete “${f.name}”?`,
          message: 'Notes inside will be moved to Recently Deleted.',
          confirmLabel: 'Delete',
          danger: true,
        })) {
          deleteFolder(f.id)
          if (ui.view.type === 'folder' && ui.view.id === f.id) setUI({ view: { type: 'all' } })
        }
      },
    },
  ]

  const renderFolders = (parentId: string | null, depth: number) => {
    const children = data.folders.filter(f => f.parentId === parentId)
    return children.map(f => {
      const hasKids = data.folders.some(k => k.parentId === f.id)
      const isOpen = expanded[f.id] ?? true
      const active = sameView(ui.view, { type: 'folder', id: f.id })
      return (
        <div key={f.id} className="folder-branch">
          <div
            className={'nav-row folder-row' + (active ? ' active' : '')}
            style={{ paddingLeft: 10 + depth * 16 }}
            onClick={() => selectView({ type: 'folder', id: f.id })}
            onContextMenu={e => { e.preventDefault(); openMenu(e.clientX, e.clientY, folderMenu(f)) }}
          >
            {hasKids ? (
              <button
                className={'chev-btn' + (isOpen ? ' open' : '')}
                onClick={e => { e.stopPropagation(); setExpanded(s => ({ ...s, [f.id]: !isOpen })) }}
              >
                <ChevronRight size={12} strokeWidth={2.2} />
              </button>
            ) : (
              <span className="chev-spacer" />
            )}
            <FolderIcon size={15} strokeWidth={1.7} className="nav-ico folder-ico" />
            <span className="nav-label">{f.name}</span>
            <span className="nav-count">{folderCounts.get(f.id) ?? 0}</span>
            <button
              className="row-more"
              title="Folder actions"
              onClick={e => { e.stopPropagation(); openMenuAt(e.currentTarget, folderMenu(f), mobile ? f.name : undefined) }}
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
          {hasKids && isOpen && <div className="folder-kids">{renderFolders(f.id, depth + 1)}</div>}
        </div>
      )
    })
  }

  const themes: { id: Theme; icon: typeof Sun; label: string }[] = [
    { id: 'light', icon: Sun, label: 'Light theme' },
    { id: 'dark', icon: Moon, label: 'Dark theme' },
    { id: 'system', icon: Monitor, label: 'System theme' },
  ]

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="brand-lockup">
          <BrandMark />
          <span className="sidebar-brand">Folio</span>
          <button
            className={`sync-pill st-${sync.status}`}
            title="Cloud Sync & Account"
            onClick={() => setUI({ syncOpen: true })}
          >
            <span className="sync-dot" />
            <span>{syncText[sync.status]}</span>
          </button>
        </div>
        {!mobile && (
          <button className="icon-btn subtle" title="Hide sidebar" onClick={() => setUI({ sidebarOpen: false })}>
            <PanelLeftClose size={16} strokeWidth={1.7} />
          </button>
        )}
      </div>

      <div className="sidebar-actions">
        <button className="cmd-trigger" onClick={() => setUI({ cmdOpen: true })}>
          <Search size={13.5} strokeWidth={2} />
          <span>Search or jump…</span>
          <kbd>⌘K</kbd>
        </button>

        <div className="quick-compose-row">
          <button className="compose-primary" onClick={onNewNote} title="New note (Ctrl+N)">
            <Plus size={15} strokeWidth={2.3} />
            <span>New Note</span>
          </button>
          <button className="compose-clip" onClick={onPasteInbox} title="Paste clipboard to Inbox (Ctrl+Shift+V)">
            <ClipboardPaste size={15} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <div className="sidebar-scroll">
        <div className="nav-group">
          <button
            className={'nav-row' + (sameView(ui.view, { type: 'all' }) ? ' active' : '')}
            onClick={() => selectView({ type: 'all' })}
          >
            <Layers size={15} strokeWidth={1.75} className="nav-ico" />
            <span className="nav-label">All Notes</span>
            <span className="nav-count">{activeNotes.length}</span>
          </button>

          <button
            className={'nav-row' + (sameView(ui.view, { type: 'clipboard' }) ? ' active' : '')}
            onClick={() => selectView({ type: 'clipboard' })}
          >
            <ClipboardList size={15} strokeWidth={1.75} className="nav-ico" />
            <span className="nav-label">Clipboard</span>
            <span className="nav-count">{data.clips.length}</span>
          </button>

          <button
            className={'nav-row' + (sameView(ui.view, { type: 'todos' }) ? ' active' : '')}
            onClick={() => selectView({ type: 'todos' })}
          >
            <CheckCircle2 size={15} strokeWidth={1.75} className="nav-ico" />
            <span className="nav-label">To-Dos</span>
            <span className="nav-count">{todoCount}</span>
          </button>

          <button
            className={'nav-row' + (sameView(ui.view, { type: 'reminders' }) ? ' active' : '')}
            onClick={() => selectView({ type: 'reminders' })}
          >
            <Bell size={15} strokeWidth={1.75} className="nav-ico" />
            <span className="nav-label">Reminders</span>
            <span className="nav-count">{reminderCount}</span>
          </button>

          {(lockedCount > 0 || vault.configured) && (
            <button
              className={'nav-row' + (sameView(ui.view, { type: 'locked' }) ? ' active' : '')}
              onClick={() => selectView({ type: 'locked' })}
            >
              {vault.unlocked
                ? <LockOpen size={15} strokeWidth={1.75} className="nav-ico" />
                : <Lock size={15} strokeWidth={1.75} className="nav-ico" />}
              <span className="nav-label">Locked</span>
              <span className="nav-count">{lockedCount}</span>
            </button>
          )}
        </div>

        <div className="nav-section-head">
          <span>Notebooks</span>
          <button className="section-add" title="New folder" onClick={() => promptNewFolder(null)}>
            <Plus size={13} strokeWidth={2.2} />
          </button>
        </div>
        <div className="nav-group">
          {data.folders.length > 0 ? renderFolders(null, 0) : (
            <div className="nav-empty">Organize notes into folders</div>
          )}
        </div>

        {data.tags.length > 0 && (
          <>
            <div className="nav-section-head">
              <span>Tags</span>
            </div>
            <div className="tag-cloud">
              {data.tags.map(t => {
                const active = sameView(ui.view, { type: 'tag', tag: t.tag })
                return (
                  <button
                    key={t.tag}
                    className={'tag-chip' + (active ? ' active' : '')}
                    onClick={() => selectView({ type: 'tag', tag: t.tag })}
                  >
                    <Hash size={11} strokeWidth={2.3} />
                    <span>{t.tag}</span>
                  </button>
                )
              })}
            </div>
          </>
        )}

        <div className="nav-group trash-group">
          <button
            className={'nav-row' + (sameView(ui.view, { type: 'trash' }) ? ' active' : '')}
            onClick={() => selectView({ type: 'trash' })}
          >
            <Trash2 size={15} strokeWidth={1.7} className="nav-ico muted" />
            <span className="nav-label">Recently Deleted</span>
            <span className="nav-count">{trashCount}</span>
          </button>
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="footer-left-btns">
          <button className="icon-btn subtle" onClick={() => promptNewFolder(null)} title="New Folder">
            <FolderPlus size={15} strokeWidth={1.8} />
          </button>
          <button className="icon-btn subtle" onClick={() => exportAllNotesMarkdown()} title="Backup all notes as Markdown">
            <Download size={15} strokeWidth={1.8} />
          </button>
          {vault.unlocked && (
            <button
              className="icon-btn accent"
              onClick={() => { lockVaultNow(); showToast('Vault locked') }}
              title="Lock Vault now"
            >
              <LockOpen size={15} strokeWidth={1.9} />
            </button>
          )}
        </div>

        <div className="theme-segmented" role="group" aria-label="Appearance">
          {themes.map(t => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                className={'seg-btn' + (ui.theme === t.id ? ' on' : '')}
                title={t.label}
                onClick={() => setUI({ theme: t.id })}
              >
                <Icon size={13} strokeWidth={1.9} />
              </button>
            )
          })}
        </div>
      </div>
    </aside>
  )
}
