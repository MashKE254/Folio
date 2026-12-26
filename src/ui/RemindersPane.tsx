import { useMemo, useState } from 'react'
import {
  ChevronLeft, PanelLeft, Bell, Plus, Check, Trash2, ArrowUpRight, Clock, Calendar,
} from 'lucide-react'
import {
  clearCompletedReminders, createReminder, deleteReminder, setReminder, snoozeReminder,
  toggleReminderDone,
} from '../data/store'
import { setUI, useData, useIsMobile, useUI } from '../data/ui'
import { showToast } from '../data/clipboard'
import { shortDate } from './format'

type UnifiedReminder = {
  key: string
  kind: 'standalone' | 'note'
  id: string
  title: string
  sub?: string
  remindAt: number
  done: boolean
}

function defaultTomorrow9(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(9, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function RemindersPane({ onOpenNote }: { onOpenNote: (id: string) => void }) {
  const ui = useUI()
  const data = useData()
  const mobile = useIsMobile()
  const [title, setTitle] = useState('')
  const [preset, setPreset] = useState<'1h' | 'tonight' | 'tomorrow' | 'custom'>('1h')
  const [customDt, setCustomDt] = useState(defaultTomorrow9)
  const [showDone, setShowDone] = useState(false)

  const items = useMemo<UnifiedReminder[]>(() => {
    const out: UnifiedReminder[] = []
    for (const r of data.reminders) {
      out.push({ key: 'r:' + r.id, kind: 'standalone', id: r.id, title: r.title, sub: r.notes, remindAt: r.remindAt, done: r.done })
    }
    for (const n of data.notes) {
      if (!n.deletedAt && n.reminderAt) {
        out.push({
          key: 'n:' + n.id,
          kind: 'note',
          id: n.id,
          title: n.title || 'Untitled Note',
          sub: n.locked ? 'Locked note' : n.snippet,
          remindAt: n.reminderAt,
          done: false,
        })
      }
    }
    return out.sort((a, b) => a.remindAt - b.remindAt)
  }, [data.reminders, data.notes])

  const now = Date.now()
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
  const endOfToday = startOfToday.getTime() + 864e5

  const active = items.filter(i => !i.done)
  const completed = items.filter(i => i.done)
  const overdue = active.filter(i => i.remindAt < now)
  const today = active.filter(i => i.remindAt >= now && i.remindAt < endOfToday)
  const upcoming = active.filter(i => i.remindAt >= endOfToday)

  const resolveTimestamp = (): number => {
    const d = new Date()
    if (preset === '1h') return Date.now() + 3600_000
    if (preset === 'tonight') {
      const target = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 20, 0, 0, 0)
      return target.getTime() > Date.now() ? target.getTime() : target.getTime() + 864e5
    }
    if (preset === 'tomorrow') return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 9, 0, 0, 0).getTime()
    const ts = new Date(customDt).getTime()
    return Number.isNaN(ts) ? Date.now() + 3600_000 : ts
  }

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    const ts = resolveTimestamp()
    createReminder(title.trim(), ts)
    setTitle('')
    showToast(`Reminder set for ${shortDate(ts)}`)
  }

  const handleDone = (item: UnifiedReminder) => {
    if (item.kind === 'standalone') toggleReminderDone(item.id)
    else {
      setReminder(item.id, null)
      showToast('Note reminder cleared')
    }
  }

  const handleSnooze = (item: UnifiedReminder, msOrTomorrow: '1h' | 'tomorrow') => {
    const d = new Date()
    const next = msOrTomorrow === '1h'
      ? Date.now() + 3600_000
      : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 9, 0, 0, 0).getTime()
    if (item.kind === 'standalone') snoozeReminder(item.id, next)
    else setReminder(item.id, next)
    showToast(`Snoozed to ${shortDate(next)}`)
  }

  const renderRow = (item: UnifiedReminder, isOverdue = false) => (
    <div key={item.key} className={'rem-row' + (item.done ? ' done' : '') + (isOverdue ? ' overdue' : '')}>
      <button
        className={'task-chk' + (item.done ? ' checked' : '')}
        onClick={() => handleDone(item)}
        aria-label="Complete reminder"
      >
        {item.done && <Check size={11.5} strokeWidth={2.8} />}
      </button>

      <div className="rem-main">
        <div className="rem-title">{item.title}</div>
        <div className="rem-meta">
          <span className={'rem-time' + (isOverdue ? ' overdue' : '')}>
            <Clock size={11} /> {shortDate(item.remindAt)}
          </span>
          {item.kind === 'note' && (
            <button className="task-source" onClick={() => onOpenNote(item.id)}>
              <span>Open note</span>
              <ArrowUpRight size={11} />
            </button>
          )}
        </div>
      </div>

      <div className="rem-actions">
        {!item.done && (
          <>
            <button className="ws-chip-btn" onClick={() => handleSnooze(item, '1h')} title="Snooze 1 hour">+1h</button>
            <button className="ws-chip-btn" onClick={() => handleSnooze(item, 'tomorrow')} title="Snooze to tomorrow 9 AM">Tmrw</button>
          </>
        )}
        {item.kind === 'standalone' && (
          <button className="mini-btn" title="Delete reminder" onClick={() => deleteReminder(item.id)}>
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </div>
  )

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
              <h1 className="ws-title">Reminders</h1>
              <span className="list-pill-count">{active.length}</span>
            </div>
          </div>

          <div className="ws-head-actions">
            {completed.length > 0 && (
              <button
                className="text-btn"
                onClick={() => { clearCompletedReminders(); showToast('Cleared completed reminders') }}
              >
                Clear done
              </button>
            )}
          </div>
        </div>

        <form className="ws-quick-form" onSubmit={handleAdd}>
          <div className="ws-input-box">
            <Bell size={14.5} strokeWidth={1.9} className="ws-input-ico" />
            <input
              className="ws-input"
              placeholder="Remind me to…"
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
            {title.trim() && (
              <button type="submit" className="btn-primary small-btn">
                <Plus size={13} /> Set
              </button>
            )}
          </div>

          <div className="rem-presets">
            {([
              ['1h', 'In 1 hour'],
              ['tonight', 'Tonight 8 PM'],
              ['tomorrow', 'Tomorrow 9 AM'],
              ['custom', 'Pick time'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={'ws-chip-btn' + (preset === id ? ' on' : '')}
                onClick={() => setPreset(id)}
              >
                {id === 'custom' && <Calendar size={11.5} />}
                <span>{label}</span>
              </button>
            ))}
            {preset === 'custom' && (
              <input
                type="datetime-local"
                className="rem-dt-input"
                value={customDt}
                onChange={e => setCustomDt(e.target.value)}
              />
            )}
          </div>
        </form>
      </header>

      <div className="ws-scroll">
        <div className="ws-container">
          {active.length === 0 && completed.length === 0 ? (
            <div className="list-empty">
              <div className="list-empty-title">No reminders scheduled</div>
              <div className="list-empty-sub">
                Add a timed reminder above or attach a reminder to any note — Folio sends native notifications on both your laptop and phone.
              </div>
            </div>
          ) : (
            <>
              {overdue.length > 0 && (
                <div className="ws-section">
                  <div className="ws-sec-label overdue">Overdue · {overdue.length}</div>
                  <div className="task-list">{overdue.map(i => renderRow(i, true))}</div>
                </div>
              )}

              {today.length > 0 && (
                <div className="ws-section">
                  <div className="ws-sec-label">Today · {today.length}</div>
                  <div className="task-list">{today.map(i => renderRow(i))}</div>
                </div>
              )}

              {upcoming.length > 0 && (
                <div className="ws-section">
                  <div className="ws-sec-label">Upcoming · {upcoming.length}</div>
                  <div className="task-list">{upcoming.map(i => renderRow(i))}</div>
                </div>
              )}

              {completed.length > 0 && (
                <div className="ws-section">
                  <button className="ws-sec-label toggle-sec" onClick={() => setShowDone(s => !s)}>
                    <span>Completed · {completed.length}</span>
                    <span>{showDone ? 'Hide' : 'Show'}</span>
                  </button>
                  {showDone && <div className="task-list">{completed.map(i => renderRow(i))}</div>}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
