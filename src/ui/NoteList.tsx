import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft, SquarePen, Search, X, Pin, Trash2, RotateCcw, FolderInput, Bell,
  ArrowUpDown, ClipboardPaste, Folder as FolderIcon, CheckCircle2, PanelLeft,
  LayoutList, LayoutGrid, MoreHorizontal, Lock,
} from 'lucide-react'
import {
  emptyTrash, folderDescendants, setColor, setWidgetNote, togglePin, trashNote, restoreNote, deleteForever,
  type NoteMeta,
} from '../data/store'
import { showToast } from '../data/clipboard'
import { attachmentURL } from '../data/attachments'
import { setUI, useData, useIsMobile, useUI, type SortBy } from '../data/ui'
import { groupByDate, shortDate } from './format'
import { openMenu, openMenuAt, type MenuItem } from './Menu'
import { buildMoveMenu } from './EditorPane'
import { askConfirm } from './Dialog'

function NoteThumb({ attId, wide = false }: { attId: string; wide?: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    attachmentURL(attId).then(u => { if (alive) setUrl(u) })
    return () => { alive = false }
  }, [attId])
  if (!url) return null
  return <img className={wide ? 'gallery-thumb' : 'note-thumb'} src={url} alt="" />
}

export function useFilteredNotes(): NoteMeta[] {
  const ui = useUI()
  const data = useData()

  return useMemo(() => {
    const q = ui.search.trim().toLowerCase()
    const isTrash = ui.view.type === 'trash'
    let list = data.notes.filter(n => (isTrash ? Boolean(n.deletedAt) : !n.deletedAt))

    if (!isTrash && !q) {
      if (ui.view.type === 'folder') {
        const ids = new Set(folderDescendants(ui.view.id))
        list = list.filter(n => n.folderId && ids.has(n.folderId))
      } else if (ui.view.type === 'tag') {
        const tag = ui.view.tag
        list = list.filter(n => n.tags.includes(tag))
      } else if (ui.view.type === 'todos') {
        list = list.filter(n => n.todos > 0)
      } else if (ui.view.type === 'reminders') {
        list = list.filter(n => n.reminderAt !== null)
      } else if (ui.view.type === 'locked') {
        list = list.filter(n => n.locked)
      }
    }

    if (q) {
      list = list.filter(n =>
        n.title.toLowerCase().includes(q)
        || n.text.toLowerCase().includes(q)
        || n.tags.some(t => t.includes(q.replace(/^#/, ''))),
      )
    }

    const cmp = (a: NoteMeta, b: NoteMeta) => {
      if (ui.sortBy === 'title') return (a.title || 'Untitled').localeCompare(b.title || 'Untitled')
      if (ui.sortBy === 'created') return b.createdAt - a.createdAt
      return b.updatedAt - a.updatedAt
    }

    return [...list].sort((a, b) => {
      if (!isTrash && a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return cmp(a, b)
    })
  }, [data.notes, data.folders, ui.view, ui.search, ui.sortBy])
}

export function NoteList({ onNewNote, onSelectNote, onPasteInbox }: {
  onNewNote: () => void
  onSelectNote: (id: string) => void
  onPasteInbox: () => void
}) {
  const ui = useUI()
  const data = useData()
  const mobile = useIsMobile()
  const notes = useFilteredNotes()
  const [pinnedOpen, setPinnedOpen] = useState(true)

  const folderMap = useMemo(() => new Map(data.folders.map(f => [f.id, f.name])), [data.folders])

  const heading = useMemo(() => {
    if (ui.search.trim()) return 'Search'
    switch (ui.view.type) {
      case 'all': return 'All Notes'
      case 'clipboard': return 'Clipboard'
      case 'todos': return 'To-Dos'
      case 'reminders': return 'Reminders'
      case 'locked': return 'Locked'
      case 'trash': return 'Recently Deleted'
      case 'tag': return `#${ui.view.tag}`
      case 'folder': return folderMap.get(ui.view.id) ?? 'Folder'
    }
  }, [ui.view, ui.search, folderMap])

  const isTrash = ui.view.type === 'trash'
  const showFolder = ui.view.type !== 'folder'
  const isGallery = ui.listMode === 'gallery'

  const pinned = useMemo(() => (isTrash ? [] : notes.filter(n => n.pinned)), [notes, isTrash])
  const regular = useMemo(() => (isTrash ? notes : notes.filter(n => !n.pinned)), [notes, isTrash])
  const groups = useMemo(() => (
    ui.sortBy === 'title' ? [{ label: '', notes: regular }] : groupByDate(regular)
  ), [regular, ui.sortBy])

  const sortMenu = (): MenuItem[] => {
    const pick = (s: SortBy) => () => setUI({ sortBy: s })
    return [
      { label: 'Date Edited', checked: ui.sortBy === 'updated', onClick: pick('updated') },
      { label: 'Date Created', checked: ui.sortBy === 'created', onClick: pick('created') },
      { label: 'Title', checked: ui.sortBy === 'title', onClick: pick('title') },
    ]
  }

  const cardMenu = (n: NoteMeta): MenuItem[] => (
    isTrash
      ? [
          { label: 'Restore Note', icon: RotateCcw, onClick: () => restoreNote(n.id) },
          {
            label: 'Delete Forever',
            icon: Trash2,
            danger: true,
            onClick: async () => {
              if (await askConfirm({ title: 'Delete forever?', message: 'This note cannot be recovered.', confirmLabel: 'Delete', danger: true })) {
                deleteForever(n.id)
              }
            },
          },
        ]
      : [
          { label: n.pinned ? 'Unpin' : 'Pin Note', icon: Pin, onClick: () => togglePin(n.id) },
          {
            label: data.widgetNoteId === n.id ? 'Unpin from Widget' : 'Pin to Phone Widget',
            icon: Pin,
            checked: data.widgetNoteId === n.id,
            onClick: () => {
              const next = data.widgetNoteId === n.id ? null : n.id
              setWidgetNote(next)
              showToast(next ? 'Pinned to Phone Widget' : 'Unpinned from Phone Widget')
            },
          },
          { label: 'Move to Folder', icon: FolderInput, sub: () => buildMoveMenu(n, data.folders) },
          { sep: true },
          { colors: n.color, onPick: c => setColor(n.id, c) },
          { sep: true },
          { label: 'Delete', icon: Trash2, danger: true, onClick: () => trashNote(n.id) },
        ]
  )

  const renderCard = (n: NoteMeta) => {
    const active = ui.selected === n.id
    const fname = showFolder && n.folderId ? folderMap.get(n.folderId) : null

    if (isGallery) {
      return (
        <div
          key={n.id}
          className={'gallery-card' + (active ? ' active' : '') + (n.color ? ` g-tint-${n.color}` : '')}
          onClick={() => onSelectNote(n.id)}
          onContextMenu={e => { e.preventDefault(); openMenu(e.clientX, e.clientY, cardMenu(n)) }}
        >
          <div className="gallery-preview">
            {n.locked ? (
              <div className="gallery-locked">
                <Lock size={16} strokeWidth={1.9} />
                <span>Encrypted</span>
              </div>
            ) : n.thumb ? (
              <NoteThumb attId={n.thumb} wide />
            ) : (
              <div className="gallery-excerpt">
                <div className="gallery-excerpt-body">{n.snippet || 'Empty note — click to start writing'}</div>
              </div>
            )}
            {n.color && <span className={`gallery-dot sw-${n.color}`} />}
          </div>
          <div className="gallery-foot">
            <div className="gallery-title">{n.title || 'New Note'}</div>
            <div className="gallery-meta">
              <span>{shortDate(n.updatedAt)}</span>
              {n.todos > 0 && <span className="g-todo"><CheckCircle2 size={10} /> {n.todos}</span>}
            </div>
          </div>
        </div>
      )
    }

    return (
      <div
        key={n.id}
        className={'note-card' + (active ? ' active' : '') + (n.color ? ` card-accent-${n.color}` : '')}
        onClick={() => onSelectNote(n.id)}
        onContextMenu={e => { e.preventDefault(); openMenu(e.clientX, e.clientY, cardMenu(n)) }}
      >
        <div className="note-card-main">
          <div className="note-card-title-row">
            {n.locked && <Lock size={12} strokeWidth={2.2} className="card-lock-ico" />}
            {n.color && <span className={`card-dot sw-${n.color}`} />}
            <span className="note-card-title">{n.title || 'New Note'}</span>
            <span className="note-card-date">{shortDate(n.updatedAt)}</span>
          </div>
          <div className="note-card-snippet">
            {n.locked ? 'Locked · End-to-end encrypted' : (n.snippet || 'No additional text')}
          </div>
          {(fname || n.todos > 0 || n.reminderAt || n.tags.length > 0) && (
            <div className="note-card-meta">
              {fname && (
                <span className="card-badge">
                  <FolderIcon size={10.5} strokeWidth={1.9} /> {fname}
                </span>
              )}
              {n.todos > 0 && (
                <span className="card-badge todo">
                  <CheckCircle2 size={10.5} strokeWidth={2} /> {n.todos}
                </span>
              )}
              {n.reminderAt && (
                <span className={'card-badge' + (n.reminderAt < Date.now() ? ' overdue' : ' reminder')}>
                  <Bell size={10.5} strokeWidth={2} /> {shortDate(n.reminderAt)}
                </span>
              )}
              {n.tags.slice(0, 2).map(t => (
                <span key={t} className="card-tag">#{t}</span>
              ))}
            </div>
          )}
        </div>
        {n.thumb && <NoteThumb attId={n.thumb} />}
        {!mobile && (
          <div className="card-hover-actions" onClick={e => e.stopPropagation()}>
            {!isTrash && (
              <button
                className={'mini-btn' + (n.pinned ? ' on' : '')}
                title={n.pinned ? 'Unpin' : 'Pin'}
                onClick={() => togglePin(n.id)}
              >
                <Pin size={12} strokeWidth={2} />
              </button>
            )}
            <button
              className="mini-btn"
              title="More"
              onClick={e => openMenuAt(e.currentTarget, cardMenu(n))}
            >
              <MoreHorizontal size={13} />
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="notelist">
      <header className="notelist-header">
        <div className="notelist-title-bar">
          {mobile ? (
            <button className="back-btn" onClick={() => setUI({ screen: 'folders' })}>
              <ChevronLeft size={19} strokeWidth={2.2} />
              <span>Folders</span>
            </button>
          ) : (
            !ui.sidebarOpen && (
              <button className="icon-btn" title="Show sidebar" onClick={() => setUI({ sidebarOpen: true })}>
                <PanelLeft size={16} strokeWidth={1.8} />
              </button>
            )
          )}

          {!mobile && (
            <div className="list-heading-group">
              <h1 className="list-heading">{heading}</h1>
              <span className="list-pill-count">{notes.length}</span>
            </div>
          )}

          <div className="list-actions">
            <div className="view-toggle" role="group" aria-label="View mode">
              <button
                className={'vt-btn' + (!isGallery ? ' on' : '')}
                title="List view"
                onClick={() => setUI({ listMode: 'list' })}
              >
                <LayoutList size={14} strokeWidth={1.9} />
              </button>
              <button
                className={'vt-btn' + (isGallery ? ' on' : '')}
                title="Gallery view"
                onClick={() => setUI({ listMode: 'gallery' })}
              >
                <LayoutGrid size={14} strokeWidth={1.9} />
              </button>
            </div>
            <button
              className="icon-btn"
              title="Sort notes"
              onClick={e => openMenuAt(e.currentTarget, sortMenu(), 'Sort By')}
            >
              <ArrowUpDown size={15} strokeWidth={1.8} />
            </button>
            {isTrash && notes.length > 0 && (
              <button
                className="text-btn danger"
                onClick={async () => {
                  if (await askConfirm({ title: 'Empty Recently Deleted?', message: 'All deleted notes will be permanently removed.', confirmLabel: 'Empty Trash', danger: true })) {
                    emptyTrash()
                  }
                }}
              >
                Empty
              </button>
            )}
          </div>
        </div>

        {mobile && <h1 className="list-heading-large">{heading}</h1>}

        <div className="search-wrap">
          <Search size={13.5} strokeWidth={2} className="search-ico" />
          <input
            className="search-input"
            placeholder="Filter notes…"
            value={ui.search}
            onChange={e => setUI({ search: e.target.value })}
          />
          {ui.search && (
            <button className="search-clear" onClick={() => setUI({ search: '' })}>
              <X size={11.5} strokeWidth={2.5} />
            </button>
          )}
        </div>
      </header>

      {isTrash && (
        <div className="trash-info">Notes are permanently removed after 30 days.</div>
      )}

      <div className="notelist-scroll">
        {notes.length === 0 ? (
          <div className="list-empty">
            <div className="list-empty-title">
              {ui.search ? 'No matching notes' : isTrash ? 'Trash is clear' : 'Nothing here yet'}
            </div>
            <div className="list-empty-sub">
              {ui.search ? 'Try a different keyword or tag.' : isTrash ? 'Deleted notes will appear here.' : 'Capture a thought, checklist, or snippet.'}
            </div>
            {!ui.search && !isTrash && (
              <button className="btn-ghost" onClick={onNewNote}>Create note</button>
            )}
          </div>
        ) : (
          <>
            {pinned.length > 0 && (
              <div className="note-section">
                <button className="section-label toggle-label" onClick={() => setPinnedOpen(o => !o)}>
                  <Pin size={11} strokeWidth={2.2} />
                  <span>Pinned</span>
                  <span className="section-count">{pinned.length}</span>
                </button>
                {pinnedOpen && (
                  <div className={isGallery ? 'gallery-grid' : 'note-cards'}>
                    {pinned.map(renderCard)}
                  </div>
                )}
              </div>
            )}

            {groups.map(g => (
              <div key={g.label || 'all'} className="note-section">
                {g.label && <div className="section-label">{g.label}</div>}
                <div className={isGallery ? 'gallery-grid' : 'note-cards'}>
                  {g.notes.map(renderCard)}
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {mobile && (
        <div className="mobile-dock-wrap">
          <div className="mobile-dock">
            <button className="dock-btn" title="Paste clipboard to Inbox" onClick={onPasteInbox}>
              <ClipboardPaste size={18} strokeWidth={1.8} />
            </button>
            <span className="dock-count">{notes.length} {notes.length === 1 ? 'Note' : 'Notes'}</span>
            {!isTrash ? (
              <button className="dock-compose" title="New Note" onClick={onNewNote}>
                <SquarePen size={17} strokeWidth={2} />
              </button>
            ) : (
              <span style={{ width: 38 }} />
            )}
          </div>
        </div>
      )}
    </section>
  )
}
