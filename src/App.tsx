import { useCallback, useEffect, type CSSProperties } from 'react'
import { createNote, discardIfEmpty, indexReady, seeds, updateNote } from './data/store'
import { ensureWelcomeNotes } from './data/seed'
import {
  captureClipboardNow, handleIncomingOSClipboard, initClipboardAutoSync, showToast, useToast,
} from './data/clipboard'
import { getUI, setUI, useData, useIsMobile, useUI } from './data/ui'
import { initSyncEngine } from './sync/engine'
import { initDesktopBridge, readSystemClipboard, startReminderWatcher } from './native/desktop'
import { initMobileBridge } from './native/mobile'
import { setOpenNoteHandler } from './editor/extensions'
import { Sidebar } from './ui/Sidebar'
import { NoteList, useFilteredNotes } from './ui/NoteList'
import { EditorPane } from './ui/EditorPane'
import { ClipboardPane } from './ui/ClipboardPane'
import { TodosPane } from './ui/TodosPane'
import { RemindersPane } from './ui/RemindersPane'
import { MenuHost } from './ui/Menu'
import { DialogHost } from './ui/Dialog'
import { CommandPalette } from './ui/CommandPalette'
import { SyncModal } from './ui/SyncModal'
import { VaultModal } from './ui/VaultModal'

function startResize(which: 'sidebarW' | 'listW', min: number, max: number) {
  return (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = getUI()[which]
    document.body.classList.add('resizing')
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(min, Math.min(max, startW + (ev.clientX - startX)))
      setUI({ [which]: next })
    }
    const onUp = () => {
      document.body.classList.remove('resizing')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }
}

export function App() {
  const ui = useUI()
  const data = useData()
  const mobile = useIsMobile()
  const filtered = useFilteredNotes()
  const toast = useToast()

  const selectNote = useCallback((id: string) => {
    const prev = getUI().selected
    if (prev && prev !== id) discardIfEmpty(prev)
    setUI(s => ({
      view: (s.view.type === 'clipboard' || s.view.type === 'todos' || s.view.type === 'reminders') ? { type: 'all' } : s.view,
      selected: id,
      screen: 'editor',
    }))
  }, [])

  const newNote = useCallback((title?: string, body?: string) => {
    const cur = getUI()
    if (cur.selected) discardIfEmpty(cur.selected)
    const folderId = cur.view.type === 'folder' ? cur.view.id : null
    const id = createNote(folderId)
    if (title || body) {
      const heading = title?.trim() || (body?.trim().split('\n')[0]?.slice(0, 72) ?? 'Shared Note')
      const content = [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: heading }] },
        ...(body ? body.split('\n').filter(Boolean).map(line => ({
          type: 'paragraph',
          content: [{ type: 'text', text: line }],
        })) : []),
      ]
      seeds.set(id, content)
      updateNote(id, {
        title: heading,
        snippet: (body ?? '').slice(0, 180),
        text: [heading, body ?? ''].filter(Boolean).join('\n'),
      })
    }
    const nextView = (cur.view.type === 'trash' || cur.view.type === 'clipboard' || cur.view.type === 'todos' || cur.view.type === 'reminders')
      ? { type: 'all' as const }
      : cur.view
    setUI({ view: nextView, selected: id, autofocus: id, screen: 'editor' })
  }, [])

  const handleAfterDelete = useCallback((deletedId: string) => {
    const remaining = filtered.filter(n => n.id !== deletedId)
    setUI({
      selected: remaining[0]?.id ?? null,
      screen: mobile ? 'list' : 'editor',
    })
  }, [filtered, mobile])

  const openClipboardView = useCallback(() => {
    setUI({ view: { type: 'clipboard' }, screen: 'list' })
  }, [])

  const handlePasteInbox = useCallback(() => {
    captureClipboardNow(openClipboardView, false)
  }, [openClipboardView])

  useEffect(() => {
    initSyncEngine()
    const unsubClip = initClipboardAutoSync()
    setOpenNoteHandler(id => {
      setUI(s => ({
        view: s.view.type === 'clipboard' ? { type: 'all' } : s.view,
        selected: id,
        screen: 'editor',
      }))
    })
    const unsubRem = startReminderWatcher(msg => showToast(msg, 4000))
    return () => { unsubClip(); unsubRem() }
  }, [])

  useEffect(() => {
    const unsubDesktop = initDesktopBridge({
      onNewNote: () => newNote(),
      onClipInbox: () => captureClipboardNow(undefined, true),
      onClipboardChanged: text => handleIncomingOSClipboard(text, true),
    })
    const unsubMobile = initMobileBridge({
      onNewNote: () => newNote(),
      onClipInbox: () => captureClipboardNow(openClipboardView, false),
      onOpenClipboard: () => openClipboardView(),
      onOpenTodos: () => setUI({ view: { type: 'todos' }, screen: 'list' }),
      onResumeClipboard: () => {
        readSystemClipboard().then(txt => { if (txt) handleIncomingOSClipboard(txt, true) }).catch(() => {})
      },
      onShareText: (title, text) => {
        newNote(title, text)
        showToast('Saved shared text to Folio')
      },
      onOpenNote: id => selectNote(id),
      onHardwareBack: () => {
        const cur = getUI()
        if (cur.cmdOpen) { setUI({ cmdOpen: false }); return true }
        if (cur.syncOpen) { setUI({ syncOpen: false }); return true }
        if (cur.screen === 'editor') { setUI({ screen: 'list' }); return true }
        if (cur.screen === 'list') { setUI({ screen: 'folders' }); return true }
        return false
      },
    })
    return () => { unsubDesktop(); unsubMobile() }
  }, [newNote, openClipboardView, selectNote])

  useEffect(() => {
    indexReady.then(() => {
      const welcomeId = ensureWelcomeNotes()
      if (welcomeId && !getUI().selected) {
        setUI({ selected: welcomeId })
      }
    })
  }, [])

  useEffect(() => {
    if (mobile) return
    if (!ui.selected && filtered.length > 0) {
      setUI({ selected: filtered[0].id })
    }
  }, [mobile, ui.selected, filtered])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      if (key === 'k') {
        e.preventDefault()
        setUI(s => ({ cmdOpen: !s.cmdOpen }))
      } else if (key === 'n' && !e.shiftKey) {
        e.preventDefault()
        newNote()
      } else if (key === 'v' && e.shiftKey) {
        e.preventDefault()
        handlePasteInbox()
      } else if (key === '\\') {
        e.preventDefault()
        setUI(s => ({ focusMode: !s.focusMode }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [newNote, handlePasteInbox])

  const selectedNote = ui.selected ? data.byId.get(ui.selected) ?? null : null
  const isDedicatedView = ui.view.type === 'clipboard' || ui.view.type === 'todos' || ui.view.type === 'reminders'

  const shellStyle = !mobile
    ? ({
        '--sidebar-w': ui.focusMode || !ui.sidebarOpen ? '0px' : `${ui.sidebarW}px`,
        '--list-w': ui.focusMode || isDedicatedView ? '0px' : `${ui.listW}px`,
      } as CSSProperties)
    : undefined

  return (
    <div
      style={shellStyle}
      className={
        'app-shell'
        + (mobile ? ` mobile screen-${ui.screen}` : '')
        + (!mobile && !ui.sidebarOpen ? ' sidebar-collapsed' : '')
        + (!mobile && ui.focusMode ? ' focus-mode' : '')
      }
    >
      <Sidebar onNewNote={() => newNote()} onPasteInbox={handlePasteInbox} />
      {!mobile && ui.sidebarOpen && !ui.focusMode && (
        <div className="pane-resizer" onMouseDown={startResize('sidebarW', 200, 320)} />
      )}
      {ui.view.type === 'clipboard' ? (
        <ClipboardPane onOpenNote={selectNote} />
      ) : ui.view.type === 'todos' ? (
        <TodosPane onOpenNote={selectNote} />
      ) : ui.view.type === 'reminders' ? (
        <RemindersPane onOpenNote={selectNote} />
      ) : (
        <>
          <NoteList onNewNote={() => newNote()} onSelectNote={selectNote} onPasteInbox={handlePasteInbox} />
          {!mobile && !ui.focusMode && (
            <div className="pane-resizer" onMouseDown={startResize('listW', 260, 440)} />
          )}
          <EditorPane
            note={selectedNote}
            onNewNote={() => newNote()}
            onOpenNote={selectNote}
            onAfterDelete={handleAfterDelete}
          />
        </>
      )}

      <MenuHost sheet={mobile} />
      <DialogHost />
      <SyncModal />
      <VaultModal />
      <CommandPalette
        onSelectNote={selectNote}
        onNewNoteWithTitle={title => newNote(title)}
        onPasteInbox={handlePasteInbox}
      />

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
