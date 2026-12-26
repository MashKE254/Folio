import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { DragHandle } from '@tiptap/extension-drag-handle-react'
import {
  ChevronLeft, MoreHorizontal, Pin, Trash2, RotateCcw, ListChecks, Table, Image as ImageIcon,
  Paperclip, Bold, Italic, Underline, Strikethrough, Highlighter, Code, Link2, Heading1, Heading2,
  List, ListOrdered, ChevronRight, Quote, Lightbulb, Bell, FolderInput, GripVertical, Undo2, Redo2,
  PanelLeft, Plus, Minus, Columns3, Rows3, ArrowUpRight, X, Camera, Check, Maximize2, Minimize2,
  Type, Folder as FolderIcon, Lock, LockOpen, Fingerprint, Download, AlertCircle,
} from 'lucide-react'
import {
  getNoteDoc, updateNote, togglePin, setColor, setReminder, setNoteLocked, setWidgetNote, moveNote, trashNote,
  restoreNote, deleteForever, seeds, type NoteMeta, type Folder,
} from '../data/store'
import {
  lockVaultNow, unlockVaultFromBiometricStorage, unlockVaultWithPassphrase, useVaultState,
} from '../data/crypto'
import { exportSingleNoteMarkdown } from '../data/export'
import { biometricLabel, isBiometricSupported, verifyBiometric } from '../native/biometrics'
import { showToast } from '../data/clipboard'
import { requestVaultUnlock } from './VaultModal'
import { derive } from '../data/derive'
import { buildExtensions } from '../editor/setup'
import { insertFiles, pickFiles } from '../editor/extensions'
import { setUI, useData, useIsMobile, useUI, type DocFont } from '../data/ui'
import { longDate, shortDate } from './format'
import { openMenuAt, type MenuItem } from './Menu'
import { askConfirm, askInput } from './Dialog'

function ReminderMenu(note: NoteMeta): MenuItem[] {
  const now = new Date()
  const laterToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.min(23, now.getHours() + 3), 0).getTime()
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0).getTime()
  const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 9, 0).getTime()
  return [
    { label: 'In 3 hours', icon: Bell, onClick: () => setReminder(note.id, laterToday) },
    { label: 'Tomorrow at 9:00 AM', icon: Bell, onClick: () => setReminder(note.id, tomorrow) },
    { label: 'Next week', icon: Bell, onClick: () => setReminder(note.id, nextWeek) },
    {
      label: 'Pick date & time…',
      icon: Bell,
      onClick: async () => {
        const base = note.reminderAt ? new Date(note.reminderAt) : new Date(tomorrow)
        const pad = (n: number) => String(n).padStart(2, '0')
        const init = `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(base.getHours())}:${pad(base.getMinutes())}`
        const res = await askInput({ title: 'Set Reminder', inputType: 'datetime-local', initial: init, confirmLabel: 'Set' })
        if (res) {
          const ts = new Date(res).getTime()
          if (!Number.isNaN(ts)) setReminder(note.id, ts)
        }
      },
    },
    ...(note.reminderAt ? [{ sep: true as const }, { label: 'Clear reminder', icon: X, danger: true, onClick: () => setReminder(note.id, null) }] : []),
  ]
}

export function buildMoveMenu(note: NoteMeta, folders: Folder[]): MenuItem[] {
  const buildTree = (parentId: string | null, depth: number): MenuItem[] =>
    folders
      .filter(f => f.parentId === parentId)
      .flatMap(f => [
        {
          label: `${'\u00A0\u00A0'.repeat(depth)}${f.name}`,
          checked: note.folderId === f.id,
          onClick: () => moveNote(note.id, f.id),
        },
        ...buildTree(f.id, depth + 1),
      ])
  return [
    { label: 'No folder (All Notes)', checked: note.folderId === null, onClick: () => moveNote(note.id, null) },
    ...(folders.length ? [{ sep: true as const }, ...buildTree(null, 0)] : []),
  ]
}

function ActiveEditor({ note, onOpenNote, onAfterDelete }: {
  note: NoteMeta
  onOpenNote: (id: string) => void
  onAfterDelete: (id: string) => void
}) {
  const ui = useUI()
  const data = useData()
  const mobile = useIsMobile()
  const isTrash = Boolean(note.deletedAt)
  const [ready, setReady] = useState(false)
  const [formatSheet, setFormatSheet] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [, setActiveSig] = useState('')
  const saveTimer = useRef<number | null>(null)
  const { doc, ready: docReady } = useMemo(() => getNoteDoc(note.id), [note.id])
  const extensions = useMemo(() => buildExtensions(doc, note.id), [doc, note.id])

  const syncToolbar = (ed: { isActive: (name: string, attrs?: Record<string, unknown>) => boolean }) => {
    const sig = [
      ed.isActive('heading', { level: 1 }), ed.isActive('heading', { level: 2 }), ed.isActive('heading', { level: 3 }),
      ed.isActive('paragraph'), ed.isActive('bold'), ed.isActive('italic'), ed.isActive('underline'),
      ed.isActive('strike'), ed.isActive('highlight'), ed.isActive('code'), ed.isActive('link'),
      ed.isActive('taskList'), ed.isActive('bulletList'), ed.isActive('orderedList'),
      ed.isActive('blockquote'), ed.isActive('callout'), ed.isActive('details'), ed.isActive('table'),
    ].map(b => (b ? '1' : '0')).join('')
    setActiveSig(prev => (prev === sig ? prev : sig))
  }

  const backlinks = useMemo(
    () => data.notes.filter(n => !n.deletedAt && n.id !== note.id && n.links.includes(note.id)),
    [data.notes, note.id],
  )
  const folder = useMemo(
    () => (note.folderId ? data.folders.find(f => f.id === note.folderId) ?? null : null),
    [data.folders, note.folderId],
  )

  const editor = useEditor({
    extensions,
    editable: !isTrash,
    editorProps: {
      attributes: { class: 'tiptap-doc', spellcheck: 'true' },
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files ?? [])]
        if (!files.length || !editor) return false
        event.preventDefault()
        insertFiles(editor, files)
        return true
      },
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files ?? [])]
        if (!files.length || !editor) return false
        event.preventDefault()
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
        insertFiles(editor, files, coords?.pos)
        return true
      },
    },
    onSelectionUpdate: ({ editor: ed }) => syncToolbar(ed),
    onUpdate: ({ editor: ed, transaction }) => {
      syncToolbar(ed)
      if (!transaction.docChanged) return
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        const d = derive(ed.state.doc)
        if (note.locked) {
          // Keep plaintext body, snippet, tags & links scrubbed from unencrypted index
          updateNote(note.id, { title: d.title, todos: d.todos, snippet: '', text: '', tags: [], links: [], thumb: null }, true)
        } else {
          updateNote(note.id, d, true)
        }
      }, 180)
    },
  }, [note.id, isTrash])

  const liveText = editor && !editor.isDestroyed ? editor.state.doc.textContent : note.text
  const stats = useMemo(() => {
    const src = (liveText || note.text).trim()
    const words = src ? src.split(/\s+/).length : 0
    const mins = Math.max(1, Math.round(words / 220))
    return { words, mins }
  }, [liveText, note.text])

  useEffect(() => {
    let cancelled = false
    setReady(false)
    docReady.then(() => {
      if (cancelled || !editor || editor.isDestroyed) return
      const seeded = seeds.get(note.id)
      const isEmptyDoc = editor.state.doc.textContent.trim() === '' && editor.state.doc.childCount <= 1
      if (seeded && isEmptyDoc) {
        editor.commands.setContent({ type: 'doc', content: seeded })
        seeds.delete(note.id)
        updateNote(note.id, derive(editor.state.doc), false)
      } else if (ui.autofocus === note.id) {
        if (isEmptyDoc) {
          editor.chain().setHeading({ level: 1 }).focus('start').run()
        } else {
          editor.commands.focus('end')
        }
        setUI({ autofocus: null })
      }
      setReady(true)
      syncToolbar(editor)
    })
    return () => {
      cancelled = true
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current)
        if (editor && !editor.isDestroyed) {
          const d = derive(editor.state.doc)
          updateNote(
            note.id,
            note.locked ? { title: d.title, todos: d.todos, snippet: '', text: '', tags: [], links: [], thumb: null } : d,
            false,
          )
        }
      }
    }
  }, [docReady, editor, note.id])

  const fontMenu = (): MenuItem[] => {
    const pick = (docFont: DocFont) => () => setUI({ docFont })
    return [
      { label: 'Editorial Serif', checked: ui.docFont === 'editorial', onClick: pick('editorial') },
      { label: 'Modern Sans', checked: ui.docFont === 'sans', onClick: pick('sans') },
      { label: 'Monospace', checked: ui.docFont === 'mono', onClick: pick('mono') },
    ]
  }

  const handleToggleLock = async () => {
    if (!note.locked) {
      if (!vault.unlocked) {
        const ok = await requestVaultUnlock()
        if (!ok) return
      }
      await setNoteLocked(note.id, true)
      showToast('Note locked & end-to-end encrypted')
    } else {
      await setNoteLocked(note.id, false)
      if (editor && !editor.isDestroyed) updateNote(note.id, derive(editor.state.doc), true)
      showToast('Lock removed from note')
    }
  }

  const vault = useVaultState()

  const openNoteMenu = (el: Element) => {
    const items: MenuItem[] = isTrash
      ? [
          { label: 'Restore Note', icon: RotateCcw, onClick: () => restoreNote(note.id) },
          {
            label: 'Delete Forever',
            icon: Trash2,
            danger: true,
            onClick: async () => {
              if (await askConfirm({ title: 'Delete forever?', message: 'This note cannot be recovered.', confirmLabel: 'Delete', danger: true })) {
                deleteForever(note.id)
                onAfterDelete(note.id)
              }
            },
          },
        ]
      : [
          { label: note.pinned ? 'Unpin Note' : 'Pin Note', icon: Pin, onClick: () => togglePin(note.id) },
          {
            label: data.widgetNoteId === note.id ? 'Unpin from Phone Widget' : 'Pin to Phone Widget',
            icon: Pin,
            checked: data.widgetNoteId === note.id,
            onClick: () => {
              const next = data.widgetNoteId === note.id ? null : note.id
              setWidgetNote(next)
              showToast(next ? 'Pinned to Phone Widget' : 'Unpinned from Phone Widget')
            },
          },
          { label: note.locked ? 'Remove Lock' : 'Lock Note (E2EE)', icon: note.locked ? LockOpen : Lock, onClick: handleToggleLock },
          { label: 'Move to Folder', icon: FolderInput, sub: () => buildMoveMenu(note, data.folders) },
          { label: note.reminderAt ? 'Edit Reminder' : 'Set Reminder', icon: Bell, sub: () => ReminderMenu(note) },
          { label: 'Typography', icon: Type, sub: fontMenu },
          { sep: true },
          { colors: note.color, onPick: c => setColor(note.id, c) },
          { sep: true },
          {
            label: 'Insert Photo',
            icon: ImageIcon,
            onClick: async () => { if (editor) insertFiles(editor, await pickFiles('image/*')) },
          },
          {
            label: 'Attach File',
            icon: Paperclip,
            onClick: async () => { if (editor) insertFiles(editor, await pickFiles()) },
          },
          {
            label: 'Export as Markdown',
            icon: Download,
            onClick: () => exportSingleNoteMarkdown(note),
          },
          { sep: true },
          {
            label: 'Delete Note',
            icon: Trash2,
            danger: true,
            onClick: () => { trashNote(note.id); onAfterDelete(note.id) },
          },
        ]
    openMenuAt(el, items, mobile ? (note.title || 'Note') : undefined)
  }

  const promptLink = async () => {
    if (!editor) return
    const prev = editor.getAttributes('link').href || ''
    const url = await askInput({ title: prev ? 'Edit Link' : 'Add Link', placeholder: 'https://example.com', initial: prev, confirmLabel: 'Apply' })
    if (url === null) return
    if (!url.trim()) editor.chain().focus().unsetLink().run()
    else editor.chain().focus().extendMarkRange('link').setLink({ href: /^https?:\/\//i.test(url) ? url : `https://${url}` }).run()
  }

  const inTable = editor?.isActive('table') ?? false

  return (
    <section className={`editor-pane font-${ui.docFont}${note.color ? ` tint-${note.color}` : ''}`}>
      <header className={'editor-topbar' + (scrolled ? ' scrolled' : '')}>
        <div className="topbar-left">
          {mobile ? (
            <button className="back-btn" onClick={() => setUI({ screen: 'list' })}>
              <ChevronLeft size={19} strokeWidth={2.2} />
              <span>Notes</span>
            </button>
          ) : (
            <>
              {(ui.focusMode || !ui.sidebarOpen) && (
                <button
                  className="icon-btn"
                  title={ui.focusMode ? 'Exit focus mode (Ctrl+\\)' : 'Show sidebar'}
                  onClick={() => setUI(ui.focusMode ? { focusMode: false } : { sidebarOpen: true })}
                >
                  <PanelLeft size={16} strokeWidth={1.8} />
                </button>
              )}
              <div className="breadcrumb">
                <button
                  className="crumb-btn"
                  onClick={() => setUI({ view: folder ? { type: 'folder', id: folder.id } : { type: 'all' }, focusMode: false })}
                >
                  <FolderIcon size={12.5} strokeWidth={1.8} />
                  <span>{folder?.name ?? 'All Notes'}</span>
                </button>
                <span className="crumb-sep">/</span>
                <span className="crumb-cur">{note.title || 'Untitled'}</span>
              </div>
            </>
          )}
        </div>

        {!mobile && !isTrash && editor && (
          <div className="glass-pill-bar">
            <button
              className={'pill-btn' + (editor.isActive('taskList') ? ' active' : '')}
              title="Checklist (Ctrl+Shift+L)"
              onClick={() => editor.chain().focus().toggleTaskList().run()}
            >
              <ListChecks size={15.5} strokeWidth={1.8} />
            </button>
            <button
              className={'pill-btn' + (inTable ? ' active' : '')}
              title="Insert Table (Ctrl+Shift+T)"
              onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            >
              <Table size={15.5} strokeWidth={1.8} />
            </button>
            <button
              className={'pill-btn' + (editor.isActive('details') ? ' active' : '')}
              title="Toggle Section"
              onClick={() => editor.chain().focus().setDetails().run()}
            >
              <ChevronRight size={15.5} strokeWidth={1.9} />
            </button>
            <button
              className={'pill-btn' + (editor.isActive('callout') ? ' active' : '')}
              title="Callout"
              onClick={() => editor.chain().focus().toggleCallout().run()}
            >
              <Lightbulb size={15.5} strokeWidth={1.8} />
            </button>
            <span className="pill-sep" />
            <button
              className="pill-btn"
              title="Insert Image"
              onClick={async () => insertFiles(editor, await pickFiles('image/*'))}
            >
              <ImageIcon size={15.5} strokeWidth={1.8} />
            </button>
            <button
              className="pill-btn"
              title="Attach File"
              onClick={async () => insertFiles(editor, await pickFiles())}
            >
              <Paperclip size={15.5} strokeWidth={1.8} />
            </button>
            <button
              className="pill-btn"
              title="Link Note ([[)"
              onClick={() => editor.chain().focus().insertContent('[[').run()}
            >
              <Link2 size={15.5} strokeWidth={1.8} />
            </button>
          </div>
        )}

        <div className="topbar-right">
          {!isTrash && editor && mobile && (
            <>
              <button className="icon-btn" title="Undo" onClick={() => editor.chain().focus().undo().run()}>
                <Undo2 size={16} strokeWidth={1.8} />
              </button>
              <button className="icon-btn" title="Redo" onClick={() => editor.chain().focus().redo().run()}>
                <Redo2 size={16} strokeWidth={1.8} />
              </button>
            </>
          )}
          {!isTrash && !mobile && (
            <>
              <button
                className="icon-btn"
                title="Typography style"
                onClick={e => openMenuAt(e.currentTarget, fontMenu(), 'Typography')}
              >
                <Type size={15.5} strokeWidth={1.8} />
              </button>
              <button
                className={'icon-btn' + (ui.focusMode ? ' active' : '')}
                title={ui.focusMode ? 'Exit focus mode (Ctrl+\\)' : 'Focus mode (Ctrl+\\)'}
                onClick={() => setUI({ focusMode: !ui.focusMode })}
              >
                {ui.focusMode ? <Minimize2 size={15.5} strokeWidth={1.8} /> : <Maximize2 size={15.5} strokeWidth={1.8} />}
              </button>
            </>
          )}
          {!isTrash && (
            <>
              {note.locked && (
                <button
                  className="icon-btn accent"
                  title="Lock Vault now"
                  onClick={() => { lockVaultNow(); showToast('Vault locked') }}
                >
                  <LockOpen size={15.5} strokeWidth={1.8} />
                </button>
              )}
              <button
                className={'icon-btn' + (note.reminderAt ? ' accent' : '')}
                title="Reminder"
                onClick={e => openMenuAt(e.currentTarget, ReminderMenu(note), 'Reminder')}
              >
                <Bell size={15.5} strokeWidth={1.8} />
              </button>
              <button
                className={'icon-btn' + (note.pinned ? ' accent' : '')}
                title={note.pinned ? 'Unpin' : 'Pin'}
                onClick={() => togglePin(note.id)}
              >
                <Pin size={15.5} strokeWidth={1.8} />
              </button>
            </>
          )}
          <button className="icon-btn" title="More actions" onClick={e => openNoteMenu(e.currentTarget)}>
            <MoreHorizontal size={17} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      {isTrash && (
        <div className="trash-banner">
          <span>This note is in Recently Deleted and is read-only.</span>
          <div className="trash-banner-actions">
            <button className="btn-pill" onClick={() => restoreNote(note.id)}>Restore</button>
            <button
              className="btn-pill danger"
              onClick={async () => {
                if (await askConfirm({ title: 'Delete forever?', message: 'This note cannot be recovered.', confirmLabel: 'Delete', danger: true })) {
                  deleteForever(note.id)
                  onAfterDelete(note.id)
                }
              }}
            >
              Delete Forever
            </button>
          </div>
        </div>
      )}

      {inTable && editor && !isTrash && (
        <div className="table-bar">
          <span className="table-bar-label">Table</span>
          <button onClick={() => editor.chain().focus().addRowAfter().run()}><Rows3 size={13} /> +Row</button>
          <button onClick={() => editor.chain().focus().addColumnAfter().run()}><Columns3 size={13} /> +Col</button>
          <button onClick={() => editor.chain().focus().deleteRow().run()}><Minus size={13} /> Row</button>
          <button onClick={() => editor.chain().focus().deleteColumn().run()}><Minus size={13} /> Col</button>
          <button className="danger" onClick={() => editor.chain().focus().deleteTable().run()}><Trash2 size={13} /> Delete</button>
        </div>
      )}

      <div
        className="editor-scroll"
        onScroll={e => setScrolled(e.currentTarget.scrollTop > 12)}
        onClick={e => { if (e.target === e.currentTarget) editor?.commands.focus('end') }}
      >
        <div className="editor-inner">
          <div className="doc-meta-strip">
            <span className="meta-date">{longDate(note.updatedAt)}</span>
            {stats.words > 0 && (
              <>
                <span className="meta-dot">·</span>
                <span className="meta-stat">{stats.words} {stats.words === 1 ? 'word' : 'words'}</span>
                <span className="meta-dot">·</span>
                <span className="meta-stat">{stats.mins} min</span>
              </>
            )}
          </div>

          {(note.reminderAt || note.color) && (
            <div className="note-pills">
              {note.reminderAt && (
                <button
                  className={'meta-pill' + (note.reminderAt < Date.now() ? ' overdue' : '')}
                  onClick={e => openMenuAt(e.currentTarget, ReminderMenu(note), 'Reminder')}
                >
                  <Bell size={11.5} strokeWidth={2} />
                  <span>{shortDate(note.reminderAt)}</span>
                </button>
              )}
              {note.color && (
                <button
                  className="meta-pill"
                  onClick={e => openMenuAt(e.currentTarget, [{ colors: note.color, onPick: c => setColor(note.id, c) }], 'Mood Color')}
                >
                  <span className={`color-dot sw-${note.color}`} />
                  <span style={{ textTransform: 'capitalize' }}>{note.color}</span>
                </button>
              )}
            </div>
          )}

          {editor && !isTrash && (
            <BubbleMenu
              editor={editor}
              shouldShow={({ editor: ed, state }) => !state.selection.empty && !ed.isActive('codeBlock') && !ed.isActive('image')}
              className="bubble-menu"
            >
              <button className={editor.isActive('heading', { level: 1 }) ? 'on' : ''} title="Title"
                onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 size={14.5} /></button>
              <button className={editor.isActive('heading', { level: 2 }) ? 'on' : ''} title="Heading"
                onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={14.5} /></button>
              <span className="bm-sep" />
              <button className={editor.isActive('bold') ? 'on' : ''} title="Bold"
                onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={14.5} /></button>
              <button className={editor.isActive('italic') ? 'on' : ''} title="Italic"
                onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={14.5} /></button>
              <button className={editor.isActive('underline') ? 'on' : ''} title="Underline"
                onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline size={14.5} /></button>
              <button className={editor.isActive('strike') ? 'on' : ''} title="Strikethrough"
                onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={14.5} /></button>
              <button className={editor.isActive('highlight') ? 'on' : ''} title="Highlight"
                onClick={() => editor.chain().focus().toggleHighlight().run()}><Highlighter size={14.5} /></button>
              <button className={editor.isActive('code') ? 'on' : ''} title="Inline code"
                onClick={() => editor.chain().focus().toggleCode().run()}><Code size={14.5} /></button>
              <span className="bm-sep" />
              <button className={editor.isActive('link') ? 'on' : ''} title="Link" onClick={promptLink}>
                <Link2 size={14.5} />
              </button>
            </BubbleMenu>
          )}

          {editor && !isTrash && !mobile && (
            <DragHandle editor={editor} className="drag-handle">
              <GripVertical size={14} strokeWidth={2} />
            </DragHandle>
          )}

          <div className="editor-surface">
            <EditorContent editor={editor} />
          </div>

          {backlinks.length > 0 && (
            <div className="backlinks">
              <div className="backlinks-title">
                <Link2 size={12.5} strokeWidth={2} />
                <span>Backlinks</span>
                <span className="backlinks-count">{backlinks.length}</span>
              </div>
              <div className="backlinks-list">
                {backlinks.map(b => (
                  <button key={b.id} className="backlink-card" onClick={() => onOpenNote(b.id)}>
                    <div className="backlink-text">
                      <span className="backlink-name">{b.title || 'Untitled'}</span>
                      {b.snippet && <span className="backlink-snip">{b.snippet}</span>}
                    </div>
                    <ArrowUpRight size={15} className="backlink-arrow" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {mobile && !isTrash && editor && (
        <div className="mobile-toolbar-wrap">
          {formatSheet && (
            <div className="mobile-format-drawer">
              <div className="fmt-row styles">
                <button className={editor.isActive('heading', { level: 1 }) ? 'on' : ''} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>Title</button>
                <button className={editor.isActive('heading', { level: 2 }) ? 'on' : ''} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>Heading</button>
                <button className={editor.isActive('heading', { level: 3 }) ? 'on' : ''} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>Subhead</button>
                <button className={editor.isActive('paragraph') ? 'on' : ''} onClick={() => editor.chain().focus().setParagraph().run()}>Body</button>
              </div>
              <div className="fmt-row marks">
                <button className={editor.isActive('bold') ? 'on' : ''} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={16} /></button>
                <button className={editor.isActive('italic') ? 'on' : ''} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={16} /></button>
                <button className={editor.isActive('underline') ? 'on' : ''} onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline size={16} /></button>
                <button className={editor.isActive('strike') ? 'on' : ''} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={16} /></button>
                <button className={editor.isActive('highlight') ? 'on' : ''} onClick={() => editor.chain().focus().toggleHighlight().run()}><Highlighter size={16} /></button>
                <button className={editor.isActive('code') ? 'on' : ''} onClick={() => editor.chain().focus().toggleCode().run()}><Code size={16} /></button>
              </div>
              <div className="fmt-row blocks">
                <button className={editor.isActive('bulletList') ? 'on' : ''} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={16} /></button>
                <button className={editor.isActive('orderedList') ? 'on' : ''} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={16} /></button>
                <button className={editor.isActive('blockquote') ? 'on' : ''} onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote size={16} /></button>
                <button className={editor.isActive('callout') ? 'on' : ''} onClick={() => editor.chain().focus().toggleCallout().run()}><Lightbulb size={16} /></button>
                <button className={editor.isActive('details') ? 'on' : ''} onClick={() => editor.chain().focus().setDetails().run()}><ChevronRight size={16} /></button>
              </div>
            </div>
          )}
          <div className="mobile-bar" onMouseDown={e => e.preventDefault()}>
            <button className={editor.isActive('taskList') ? 'on' : ''} title="Checklist"
              onClick={() => editor.chain().focus().toggleTaskList().run()}><ListChecks size={19} strokeWidth={1.8} /></button>
            <button className={formatSheet ? 'on' : ''} title="Formatting"
              onClick={() => setFormatSheet(s => !s)}><span className="aa-btn">Aa</span></button>
            <button title="Table" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
              <Table size={19} strokeWidth={1.8} />
            </button>
            <button title="Camera" onClick={async () => insertFiles(editor, await pickFiles('image/*', true))}>
              <Camera size={19} strokeWidth={1.8} />
            </button>
            <button title="Photo" onClick={async () => insertFiles(editor, await pickFiles('image/*'))}>
              <ImageIcon size={19} strokeWidth={1.8} />
            </button>
            <button title="Blocks menu" onClick={() => editor.chain().focus().insertContent('/').run()}>
              <Plus size={19} strokeWidth={2} />
            </button>
            <button title="Done" className="done-btn" onClick={() => { setFormatSheet(false); editor.commands.blur() }}>
              <Check size={18} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function LockedShield({ note }: { note: NoteMeta }) {
  const ui = useUI()
  const mobile = useIsMobile()
  const vault = useVaultState()
  const [pass, setPass] = useState('')
  const [bioAvail, setBioAvail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    isBiometricSupported().then(setBioAvail)
  }, [])

  const tryBio = async () => {
    setBusy(true)
    setErr(null)
    try {
      const ok = await verifyBiometric(`Unlock “${note.title || 'Locked Note'}”`)
      if (!ok) { setErr(`${biometricLabel()} verification cancelled.`); return }
      const unlocked = await unlockVaultFromBiometricStorage()
      if (!unlocked) setErr('Enter your vault passphrase once to re-link biometrics.')
    } finally {
      setBusy(false)
    }
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const ok = await unlockVaultWithPassphrase(pass, bioAvail)
      if (!ok) setErr('Incorrect vault passphrase.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="editor-pane empty-state">
      <header className="editor-topbar">
        <div className="topbar-left">
          {mobile ? (
            <button className="back-btn" onClick={() => setUI({ screen: 'list' })}>
              <ChevronLeft size={19} strokeWidth={2.2} />
              <span>Notes</span>
            </button>
          ) : (
            (ui.focusMode || !ui.sidebarOpen) && (
              <button className="icon-btn" title="Show sidebar" onClick={() => setUI({ sidebarOpen: true, focusMode: false })}>
                <PanelLeft size={16} strokeWidth={1.8} />
              </button>
            )
          )}
        </div>
      </header>
      <div className="empty-body">
        <div className="lock-crest"><Lock size={24} strokeWidth={1.8} /></div>
        <div className="empty-title">{note.title || 'Locked Note'}</div>
        <div className="empty-sub">End-to-end encrypted with AES-256-GCM.</div>

        <form className="lock-form" onSubmit={onSubmit}>
          {vault.biometricSaved && bioAvail && (
            <>
              <button type="button" className="btn-primary bio-btn" disabled={busy} onClick={tryBio}>
                <Fingerprint size={16} />
                <span>Unlock with {biometricLabel()}</span>
              </button>
              <div className="or-divider"><span>or enter passphrase</span></div>
            </>
          )}
          <input
            className="dialog-input"
            type="password"
            placeholder="Vault passphrase"
            value={pass}
            onChange={e => setPass(e.target.value)}
            required
          />
          {err && (
            <div className="sync-alert err">
              <AlertCircle size={14} />
              <span>{err}</span>
            </div>
          )}
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'Decrypting…' : 'Unlock Note'}
          </button>
        </form>
      </div>
    </section>
  )
}

export function EditorPane({ note, onNewNote, onOpenNote, onAfterDelete }: {
  note: NoteMeta | null
  onNewNote: () => void
  onOpenNote: (id: string) => void
  onAfterDelete: (id: string) => void
}) {
  const ui = useUI()
  const mobile = useIsMobile()
  const vault = useVaultState()
  if (!note) {
    return (
      <section className="editor-pane empty-state">
        <header className="editor-topbar">
          <div className="topbar-left">
            {!mobile && (ui.focusMode || !ui.sidebarOpen) && (
              <button className="icon-btn" title="Show sidebar" onClick={() => setUI({ sidebarOpen: true, focusMode: false })}>
                <PanelLeft size={16} strokeWidth={1.8} />
              </button>
            )}
          </div>
        </header>
        <div className="empty-body">
          <div className="empty-title">No note selected</div>
          <div className="empty-sub">Choose a note from the list, or start a new page.</div>
          <button className="btn-primary" onClick={onNewNote}>New Note</button>
          <div className="empty-shortcuts">
            <span><kbd>⌘N</kbd> New note</span>
            <span><kbd>⌘K</kbd> Quick jump</span>
            <span><kbd>⌘⇧V</kbd> Capture clipboard</span>
          </div>
        </div>
      </section>
    )
  }
  if (note.locked && !vault.unlocked) {
    return <LockedShield key={note.id} note={note} />
  }
  return <ActiveEditor key={note.id} note={note} onOpenNote={onOpenNote} onAfterDelete={onAfterDelete} />
}
