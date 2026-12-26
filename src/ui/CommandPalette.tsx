import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Plus, Search, ClipboardPaste, Sun, Moon, Monitor, Maximize2, Type, Cloud, Download, Lock } from 'lucide-react'
import { setUI, useData, useUI, type DocFont } from '../data/ui'
import { exportAllNotesMarkdown } from '../data/export'
import { lockVaultNow, useVaultState } from '../data/crypto'
import { showToast } from '../data/clipboard'
import { shortDate } from './format'

type CmdEntry = {
  key: string
  section: 'Notes' | 'Actions'
  title: string
  sub?: string
  meta?: string
  kind: 'note' | 'create' | 'paste' | 'theme' | 'focus' | 'font' | 'sync' | 'export' | 'lock'
  run: () => void
}

export function CommandPalette({ onSelectNote, onNewNoteWithTitle, onPasteInbox }: {
  onSelectNote: (id: string) => void
  onNewNoteWithTitle: (title: string) => void
  onPasteInbox: () => void
}) {
  const ui = useUI()
  const data = useData()
  const vault = useVaultState()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const folderMap = useMemo(() => new Map(data.folders.map(f => [f.id, f.name])), [data.folders])

  useEffect(() => {
    if (!ui.cmdOpen) return
    setQuery('')
    setActive(0)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [ui.cmdOpen])

  const items = useMemo<CmdEntry[]>(() => {
    const q = query.trim().toLowerCase()
    const matches: CmdEntry[] = data.notes
      .filter(n => !n.deletedAt)
      .filter(n => !q || n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q) || n.tags.some(t => t.includes(q.replace(/^#/, ''))))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 7)
      .map(n => ({
        key: n.id,
        section: 'Notes',
        title: n.title || 'New Note',
        sub: n.snippet || 'Empty note',
        meta: (n.folderId ? `${folderMap.get(n.folderId)} · ` : '') + shortDate(n.updatedAt),
        kind: 'note',
        run: () => { setUI({ cmdOpen: false }); onSelectNote(n.id) },
      }))

    const actions: CmdEntry[] = [
      ...(query.trim() ? [{
        key: '__create__',
        section: 'Actions' as const,
        title: `Create “${query.trim()}”`,
        sub: 'Start a fresh note',
        meta: '↵',
        kind: 'create' as const,
        run: () => { setUI({ cmdOpen: false }); onNewNoteWithTitle(query.trim()) },
      }] : []),
      {
        key: '__paste__',
        section: 'Actions',
        title: 'Quick Paste to Clipboard Inbox',
        sub: 'Save current clipboard across devices',
        meta: '⌘⇧V',
        kind: 'paste',
        run: () => { setUI({ cmdOpen: false }); onPasteInbox() },
      },
      ...(!q || 'sync cloud supabase account login sign in'.includes(q) ? [{
        key: '__sync__',
        section: 'Actions' as const,
        title: 'Cloud Sync & Account',
        sub: 'Configure Supabase or sign in to sync across devices',
        kind: 'sync' as const,
        run: () => setUI({ syncOpen: true, cmdOpen: false }),
      }] : []),
      ...(!q || 'export backup markdown md obsidian'.includes(q) ? [{
        key: '__export__',
        section: 'Actions' as const,
        title: 'Backup All Notes as Markdown',
        sub: 'Export Obsidian-compatible .md files & folders',
        kind: 'export' as const,
        run: () => { setUI({ cmdOpen: false }); exportAllNotesMarkdown() },
      }] : []),
      ...(vault.unlocked && (!q || 'lock vault encrypt private'.includes(q)) ? [{
        key: '__lock__',
        section: 'Actions' as const,
        title: 'Lock Vault Now',
        sub: 'Hide and re-lock all encrypted notes immediately',
        kind: 'lock' as const,
        run: () => { lockVaultNow(); setUI({ cmdOpen: false }); showToast('Vault locked') },
      }] : []),
      ...(!q || 'focus zen distraction full'.includes(q) ? [{
        key: '__focus__',
        section: 'Actions' as const,
        title: ui.focusMode ? 'Exit Focus Mode' : 'Enter Focus Mode',
        sub: 'Hide sidebars for distraction-free writing',
        meta: '⌘\\',
        kind: 'focus' as const,
        run: () => setUI({ focusMode: !ui.focusMode, cmdOpen: false }),
      }] : []),
      ...(!q || 'font serif editorial sans mono typography'.includes(q) ? [{
        key: '__font__',
        section: 'Actions' as const,
        title: `Switch Typography (currently ${ui.docFont})`,
        sub: 'Editorial Serif · Clean Sans · Monospace',
        kind: 'font' as const,
        run: () => {
          const order: DocFont[] = ['editorial', 'sans', 'mono']
          setUI({ docFont: order[(order.indexOf(ui.docFont) + 1) % order.length], cmdOpen: false })
        },
      }] : []),
      ...(!q || 'theme dark light system appearance'.includes(q) ? [{
        key: '__theme__',
        section: 'Actions' as const,
        title: `Switch Appearance (currently ${ui.theme})`,
        sub: 'Dark · Light · System',
        kind: 'theme' as const,
        run: () => {
          const order = ['dark', 'light', 'system'] as const
          setUI({ theme: order[(order.indexOf(ui.theme) + 1) % order.length], cmdOpen: false })
        },
      }] : []),
    ]

    return [...matches, ...actions]
  }, [data.notes, folderMap, query, ui.theme, ui.focusMode, ui.docFont, onSelectNote, onNewNoteWithTitle, onPasteInbox])

  useEffect(() => setActive(0), [query])

  if (!ui.cmdOpen) return null

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setUI({ cmdOpen: false }); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => (a + 1) % Math.max(1, items.length)); return }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => (a - 1 + Math.max(1, items.length)) % Math.max(1, items.length)); return }
    if (e.key === 'Enter' && items[active]) { e.preventDefault(); items[active].run() }
  }

  let lastSection = ''

  return (
    <div className="cmd-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setUI({ cmdOpen: false }) }}>
      <div className="cmd-box" onKeyDown={onKeyDown}>
        <div className="cmd-input-row">
          <Search size={16} strokeWidth={2} className="cmd-ico" />
          <input
            ref={inputRef}
            className="cmd-input"
            placeholder="Search notes, #tags, or run a command…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <kbd className="cmd-esc">ESC</kbd>
        </div>

        <div className="cmd-list">
          {items.map((it, i) => {
            const showHead = it.section !== lastSection
            lastSection = it.section
            return (
              <div key={it.key}>
                {showHead && <div className="cmd-sec">{it.section}</div>}
                <button
                  className={'cmd-item' + (i === active ? ' active' : '')}
                  onMouseEnter={() => setActive(i)}
                  onClick={it.run}
                >
                  <span className="cmd-item-ico">
                    {it.kind === 'create' ? <Plus size={14} /> :
                      it.kind === 'paste' ? <ClipboardPaste size={14} /> :
                        it.kind === 'sync' ? <Cloud size={14} /> :
                          it.kind === 'export' ? <Download size={14} /> :
                            it.kind === 'lock' ? <Lock size={14} /> :
                              it.kind === 'focus' ? <Maximize2 size={13.5} /> :
                            it.kind === 'font' ? <Type size={14} /> :
                              it.kind === 'theme' ? (ui.theme === 'dark' ? <Moon size={14} /> : ui.theme === 'light' ? <Sun size={14} /> : <Monitor size={14} />) :
                                <FileText size={14} />}
                  </span>
                  <span className="cmd-item-text">
                    <span className="cmd-item-title">{it.title}</span>
                    {it.sub && <span className="cmd-item-sub">{it.sub}</span>}
                  </span>
                  {it.meta && <span className="cmd-item-meta">{it.meta}</span>}
                </button>
              </div>
            )
          })}
        </div>

        <div className="cmd-footer">
          <span><kbd>↑↓</kbd> Navigate</span>
          <span><kbd>↵</kbd> Select</span>
          <span><kbd>ESC</kbd> Dismiss</span>
        </div>
      </div>
    </div>
  )
}
