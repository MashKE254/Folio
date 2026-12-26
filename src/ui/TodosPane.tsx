import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft, ChevronDown, ChevronRight, PanelLeft, Plus, Pin, MoreHorizontal, Trash2,
  Check, X, Search, Smartphone, RotateCcw, Eraser, ArrowUpRight,
} from 'lucide-react'
import {
  addTodoListItem, clearDoneTodoListItems, createTodoList, deleteTodoList, deleteTodoListItem,
  renameTodoList, setTodoListColor, setWidgetList, toggleTodoListItem, toggleTodoListPin,
  uncheckAllTodoListItems, updateTodoListItemText, type TodoListCard,
} from '../data/store'
import { applyWidgetTaskToggle, extractTasksFromNote, type ExtractedTask } from '../data/tasks'
import { setUI, useData, useIsMobile, useUI } from '../data/ui'
import { showToast } from '../data/clipboard'
import { openMenuAt, type MenuItem } from './Menu'
import { askConfirm } from './Dialog'

function KeepListCard({
  list,
  isWidgetPinned,
  autoFocusTitle,
  onClearAutoFocus,
}: {
  list: TodoListCard
  isWidgetPinned: boolean
  autoFocusTitle: boolean
  onClearAutoFocus: () => void
}) {
  const [title, setTitle] = useState(list.title)
  const [newItem, setNewItem] = useState('')
  const [showDone, setShowDone] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setTitle(list.title) }, [list.title])
  useEffect(() => {
    if (!autoFocusTitle) return
    requestAnimationFrame(() => {
      titleRef.current?.focus()
      titleRef.current?.select()
      onClearAutoFocus()
    })
  }, [autoFocusTitle, onClearAutoFocus])

  const openItems = useMemo(() => list.items.filter(i => !i.done), [list.items])
  const doneItems = useMemo(() => list.items.filter(i => i.done), [list.items])

  const commitTitle = () => {
    const t = title.trim()
    if (t !== list.title) renameTodoList(list.id, t || 'Untitled List')
  }

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newItem.trim()) return
    addTodoListItem(list.id, newItem.trim())
    setNewItem('')
    requestAnimationFrame(() => addRef.current?.focus())
  }

  const openCardMenu = (el: Element) => {
    const items: MenuItem[] = [
      {
        label: isWidgetPinned ? 'Unpin from Phone Widget' : 'Pin to Phone Widget',
        icon: Smartphone,
        checked: isWidgetPinned,
        onClick: () => {
          const next = isWidgetPinned ? null : list.id
          setWidgetList(next)
          showToast(next ? `Pinned “${list.title || 'List'}” to Phone Widget` : 'Unpinned from Phone Widget')
        },
      },
      { label: list.pinned ? 'Unpin from top' : 'Pin to top', icon: Pin, onClick: () => toggleTodoListPin(list.id) },
      { sep: true },
      { colors: list.color, onPick: c => setTodoListColor(list.id, c) },
      { sep: true },
      ...(doneItems.length > 0 ? [
        { label: 'Uncheck all items', icon: RotateCcw, onClick: () => { uncheckAllTodoListItems(list.id); showToast('Reset all items') } },
        { label: 'Remove checked items', icon: Eraser, onClick: () => { clearDoneTodoListItems(list.id); showToast('Cleared checked items') } },
        { sep: true as const },
      ] : []),
      {
        label: 'Delete list',
        icon: Trash2,
        danger: true,
        onClick: async () => {
          if (await askConfirm({
            title: `Delete “${list.title || 'Untitled List'}”?`,
            message: 'All items in this checklist card will be removed.',
            confirmLabel: 'Delete',
            danger: true,
          })) {
            deleteTodoList(list.id)
          }
        },
      },
    ]
    openMenuAt(el, items, list.title || 'List')
  }

  return (
    <article className={'keep-card' + (list.color ? ` kc-${list.color}` : '')}>
      <div className="keep-card-head">
        <input
          ref={titleRef}
          className="keep-card-title"
          value={title}
          placeholder="List title"
          onChange={e => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commitTitle()
              addRef.current?.focus()
            }
          }}
        />
        <div className="keep-card-tools">
          {list.items.length > 0 && (
            <span className="keep-progress">{doneItems.length}/{list.items.length}</span>
          )}
          <button
            className={'keep-ico-btn' + (isWidgetPinned ? ' on' : '')}
            title={isWidgetPinned ? 'Pinned to Phone Widget (click to unpin)' : 'Pin this list to Phone Widget'}
            onClick={() => {
              const next = isWidgetPinned ? null : list.id
              setWidgetList(next)
              showToast(next ? `Pinned “${list.title || 'List'}” to Phone Widget` : 'Unpinned from Phone Widget')
            }}
          >
            <Smartphone size={13.5} strokeWidth={1.9} />
          </button>
          <button
            className={'keep-ico-btn' + (list.pinned ? ' on' : '')}
            title={list.pinned ? 'Unpin' : 'Pin to top'}
            onClick={() => toggleTodoListPin(list.id)}
          >
            <Pin size={13} strokeWidth={1.9} />
          </button>
          <button
            className="keep-ico-btn"
            title="List options"
            onClick={e => openCardMenu(e.currentTarget)}
          >
            <MoreHorizontal size={14.5} />
          </button>
        </div>
      </div>

      {isWidgetPinned && (
        <div className="keep-widget-tag">
          <Smartphone size={10.5} strokeWidth={2} />
          <span>On Phone Widget</span>
        </div>
      )}

      <div className="keep-items">
        {openItems.map(item => (
          <div key={item.id} className="keep-item">
            <button
              className="task-chk"
              onClick={() => toggleTodoListItem(list.id, item.id, true)}
              aria-label="Check item"
            />
            <input
              className="keep-item-input"
              value={item.text}
              onChange={e => updateTodoListItemText(list.id, item.id, e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addRef.current?.focus()
                }
              }}
            />
            <button
              className="keep-item-del"
              title="Remove item"
              onClick={() => deleteTodoListItem(list.id, item.id)}
            >
              <X size={13} />
            </button>
          </div>
        ))}

        <form className="keep-add-row" onSubmit={handleAddItem}>
          <Plus size={14} strokeWidth={2} className="keep-add-ico" />
          <input
            ref={addRef}
            className="keep-add-input"
            placeholder="List item"
            value={newItem}
            onChange={e => setNewItem(e.target.value)}
          />
          {newItem.trim() && (
            <button type="submit" className="keep-add-submit">Add</button>
          )}
        </form>
      </div>

      {doneItems.length > 0 && (
        <div className="keep-done-section">
          <button className="keep-done-toggle" onClick={() => setShowDone(s => !s)}>
            {showDone ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>{doneItems.length} completed {doneItems.length === 1 ? 'item' : 'items'}</span>
          </button>
          {showDone && (
            <div className="keep-done-items">
              {doneItems.map(item => (
                <div key={item.id} className="keep-item done">
                  <button
                    className="task-chk checked"
                    onClick={() => toggleTodoListItem(list.id, item.id, false)}
                    aria-label="Uncheck item"
                  >
                    <Check size={11} strokeWidth={2.8} />
                  </button>
                  <span className="keep-done-text">{item.text}</span>
                  <button
                    className="keep-item-del"
                    title="Remove item"
                    onClick={() => deleteTodoListItem(list.id, item.id)}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  )
}

export function TodosPane({ onOpenNote }: { onOpenNote: (id: string) => void }) {
  const ui = useUI()
  const data = useData()
  const mobile = useIsMobile()
  const [query, setQuery] = useState('')
  const [focusListId, setFocusListId] = useState<string | null>(null)
  const [noteTasks, setNoteTasks] = useState<ExtractedTask[]>([])
  const [showNoteTasks, setShowNoteTasks] = useState(true)
  const [refreshTick, setRefreshTick] = useState(0)

  // Extract open checklist items from regular Notes (shown tucked cleanly at the bottom if any exist)
  const notesSig = useMemo(
    () => data.notes.filter(n => !n.deletedAt && !n.locked && n.todos > 0).map(n => `${n.id}:${n.updatedAt}:${n.todos}`).join('|'),
    [data.notes],
  )
  useEffect(() => {
    let alive = true
    const candidates = data.notes
      .filter(n => !n.deletedAt && !n.locked && n.todos > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12)
    Promise.all(candidates.map(n => extractTasksFromNote(n.id, n.title || 'Untitled')))
      .then(groups => {
        if (!alive) return
        setNoteTasks(groups.flat().filter(t => !t.checked))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [notesSig, refreshTick])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return data.todoLists
    return data.todoLists.filter(
      l => l.title.toLowerCase().includes(q) || l.items.some(i => i.text.toLowerCase().includes(q)),
    )
  }, [data.todoLists, query])

  const pinned = useMemo(() => filtered.filter(l => l.pinned), [filtered])
  const others = useMemo(() => filtered.filter(l => !l.pinned), [filtered])

  const totalOpen = useMemo(
    () => data.todoLists.reduce((sum, l) => sum + l.items.filter(i => !i.done).length, 0) + noteTasks.length,
    [data.todoLists, noteTasks],
  )

  const handleCreateList = (presetTitle = '', pin = false, pinWidget = false) => {
    const id = createTodoList(presetTitle || 'New List', [], null, pin)
    if (pinWidget) setWidgetList(id)
    setFocusListId(id)
  }

  const handleToggleNoteTask = async (t: ExtractedTask) => {
    setNoteTasks(prev => prev.filter(x => !(x.noteId === t.noteId && x.index === t.index)))
    await applyWidgetTaskToggle(t.noteId, t.index, true)
    setRefreshTick(n => n + 1)
  }

  return (
    <section className="workspace-pane">
      <header className="ws-header">
        <div className="ws-head-row">
          <div className="ws-head-left">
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
            <div className="ws-title-group">
              <h1 className="ws-title">To-Dos</h1>
              <span className="list-pill-count">{totalOpen}</span>
            </div>
          </div>

          <div className="ws-head-actions">
            {!mobile && (
              <div className="search-wrap clip-search">
                <Search size={13.5} strokeWidth={2} className="search-ico" />
                <input
                  className="search-input"
                  placeholder="Filter lists…"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                />
                {query && (
                  <button className="search-clear" onClick={() => setQuery('')}>
                    <X size={11.5} strokeWidth={2.5} />
                  </button>
                )}
              </div>
            )}
            <button className="btn-primary small-btn inline-flex-btn" onClick={() => handleCreateList()}>
              <Plus size={14} strokeWidth={2.2} />
              <span>New List</span>
            </button>
          </div>
        </div>
      </header>

      <div className="ws-scroll">
        <div className="keep-board-wrap">
          {data.todoLists.length === 0 ? (
            <div className="list-empty">
              <div className="list-empty-title">Create separate checklist cards</div>
              <div className="list-empty-sub">
                Keep Today, Groceries, Work, or Packing in separate cards — and tap the phone icon on any card to pin it live to your Android home screen.
              </div>
              <div className="starter-chips">
                <button className="btn-primary small-btn" onClick={() => handleCreateList('Today', true, true)}>+ Today (Pin to Widget)</button>
                <button className="btn-ghost small" onClick={() => handleCreateList('Groceries')}>+ Groceries</button>
                <button className="btn-ghost small" onClick={() => handleCreateList('Work')}>+ Work</button>
              </div>
            </div>
          ) : (
            <>
              {pinned.length > 0 && (
                <div className="keep-group">
                  <div className="ws-sec-label">Pinned</div>
                  <div className="keep-grid">
                    {pinned.map(l => (
                      <KeepListCard
                        key={l.id}
                        list={l}
                        isWidgetPinned={data.widgetListId === l.id}
                        autoFocusTitle={focusListId === l.id}
                        onClearAutoFocus={() => setFocusListId(null)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {others.length > 0 && (
                <div className="keep-group">
                  {pinned.length > 0 && <div className="ws-sec-label">Lists</div>}
                  <div className="keep-grid">
                    {others.map(l => (
                      <KeepListCard
                        key={l.id}
                        list={l}
                        isWidgetPinned={data.widgetListId === l.id}
                        autoFocusTitle={focusListId === l.id}
                        onClearAutoFocus={() => setFocusListId(null)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {noteTasks.length > 0 && (
            <div className="keep-group note-tasks-footer">
              <button className="ws-sec-label toggle-sec" onClick={() => setShowNoteTasks(s => !s)}>
                <span>From Notes · {noteTasks.length}</span>
                <span>{showNoteTasks ? 'Hide' : 'Show'}</span>
              </button>
              {showNoteTasks && (
                <div className="task-list">
                  {noteTasks.map(t => (
                    <div key={`${t.noteId}-${t.index}`} className="task-row">
                      <button
                        className="task-chk"
                        onClick={() => handleToggleNoteTask(t)}
                        aria-label="Check item"
                      />
                      <div className="task-main">
                        <span className="task-text">{t.text}</span>
                        <button className="task-source" onClick={() => onOpenNote(t.noteId)}>
                          <span>{t.noteTitle}</span>
                          <ArrowUpRight size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
