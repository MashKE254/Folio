import { useMemo, useState } from 'react'
import {
  ChevronLeft, Copy, Check, ExternalLink, Pin, Trash2, FilePlus2, ClipboardPaste,
  Link2, Code2, Palette, Mail, Phone, AlignLeft, Search, X, PanelLeft, Laptop, Smartphone,
} from 'lucide-react'
import {
  addClip, clearUnpinnedClips, createNote, deleteClip, seeds, toggleClipPin, updateNote,
  type ClipItem, type ClipKind,
} from '../data/store'
import {
  captureClipboardNow, copyClipToOS, setAutoClipboard, showToast, useAutoClipboard,
} from '../data/clipboard'
import { currentDeviceName } from '../native/desktop'
import { setUI, useData, useIsMobile, useUI } from '../data/ui'
import { shortDate } from './format'
import { askConfirm } from './Dialog'

type FilterKind = 'all' | 'link' | 'code' | 'text'

function normalizeHref(raw: string): string {
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
}

function getHostname(raw: string): string {
  try {
    return new URL(normalizeHref(raw)).hostname.replace(/^www\./, '')
  } catch {
    return raw
  }
}

function kindMeta(kind: ClipKind) {
  switch (kind) {
    case 'link': return { label: 'Link', icon: Link2 }
    case 'code': return { label: 'Code', icon: Code2 }
    case 'color': return { label: 'Color', icon: Palette }
    case 'email': return { label: 'Email', icon: Mail }
    case 'phone': return { label: 'Phone', icon: Phone }
    default: return { label: 'Text', icon: AlignLeft }
  }
}

export function ClipboardPane({ onOpenNote }: { onOpenNote: (id: string) => void }) {
  const ui = useUI()
  const data = useData()
  const mobile = useIsMobile()
  const autoSync = useAutoClipboard()
  const [filter, setFilter] = useState<FilterKind>('all')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const clips = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.clips.filter(c => {
      if (filter === 'link' && c.kind !== 'link') return false
      if (filter === 'code' && c.kind !== 'code') return false
      if (filter === 'text' && (c.kind === 'link' || c.kind === 'code')) return false
      if (q && !c.content.toLowerCase().includes(q) && !c.device.toLowerCase().includes(q)) return false
      return true
    })
  }, [data.clips, filter, query])

  const handleCopy = async (c: ClipItem) => {
    await copyClipToOS(c.content)
    setCopiedId(c.id)
    window.setTimeout(() => setCopiedId(cur => (cur === c.id ? null : cur)), 1400)
  }

  const handlePromoteToNote = (c: ClipItem) => {
    const id = createNote(null)
    const firstLine = c.content.split('\n')[0].trim()
    const title = c.kind === 'link' ? getHostname(c.content) : firstLine.slice(0, 72) || 'Clipped Note'

    let bodyNode: Record<string, unknown>
    if (c.kind === 'link') {
      const href = normalizeHref(c.content)
      bodyNode = {
        type: 'paragraph',
        content: [{ type: 'text', text: c.content, marks: [{ type: 'link', attrs: { href } }] }],
      }
    } else if (c.kind === 'code') {
      bodyNode = {
        type: 'codeBlock',
        content: [{ type: 'text', text: c.content }],
      }
    } else {
      bodyNode = {
        type: 'paragraph',
        content: [{ type: 'text', text: c.content }],
      }
    }

    seeds.set(id, [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] },
      bodyNode,
    ])
    updateNote(id, { title, snippet: c.content.slice(0, 180), text: `${title}\n${c.content}` }, true)
    setUI({ view: { type: 'all' } })
    onOpenNote(id)
    showToast('Saved clip as a note')
  }

  const submitDraft = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.trim()) return
    addClip(draft.trim(), currentDeviceName())
    setDraft('')
    showToast('Added to synced Clipboard')
  }

  const unpinnedCount = data.clips.filter(c => !c.pinned).length

  return (
    <section className="clipboard-pane">
      <header className="clip-header">
        <div className="clip-head-row">
          <div className="clip-head-left">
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
            <div className="clip-title-group">
              <h1 className="clip-title">Clipboard</h1>
              <span className="list-pill-count">{data.clips.length}</span>
            </div>
          </div>

          <div className="clip-head-actions">
            <button
              className={'autosync-toggle' + (autoSync ? ' on' : '')}
              onClick={() => {
                setAutoClipboard(!autoSync)
                showToast(!autoSync ? 'Auto-sync clipboard enabled' : 'Auto-sync clipboard paused')
              }}
              title="Automatically sync new copies between your laptop and phone clipboards"
            >
              <span className="autosync-dot" />
              <span>{autoSync ? 'Auto-sync On' : 'Auto-sync Off'}</span>
            </button>
            <button className="btn-ghost small" onClick={() => captureClipboardNow()} title="Read current clipboard now">
              <ClipboardPaste size={13.5} />
              <span>Capture</span>
            </button>
            {unpinnedCount > 0 && (
              <button
                className="text-btn danger"
                onClick={async () => {
                  if (await askConfirm({
                    title: 'Clear clipboard history?',
                    message: 'Unpinned items will be removed across all devices. Pinned clips stay.',
                    confirmLabel: 'Clear',
                    danger: true,
                  })) {
                    clearUnpinnedClips()
                  }
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="clip-controls-row">
          <div className="clip-filters" role="tablist">
            {([
              ['all', 'All'],
              ['link', 'Links'],
              ['code', 'Code'],
              ['text', 'Text'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                className={'clip-filter-btn' + (filter === id ? ' on' : '')}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="search-wrap clip-search">
            <Search size={13.5} strokeWidth={2} className="search-ico" />
            <input
              className="search-input"
              placeholder="Search clipboard…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            {query && (
              <button className="search-clear" onClick={() => setQuery('')}>
                <X size={11.5} strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>

        <form className="clip-quick-add" onSubmit={submitDraft}>
          <input
            className="clip-add-input"
            placeholder="Paste a link, code snippet, or text here to sync immediately…"
            value={draft}
            onChange={e => setDraft(e.target.value)}
          />
          {draft.trim() && (
            <button type="submit" className="btn-primary small-btn">Save</button>
          )}
        </form>
      </header>

      <div className="clip-scroll">
        <div className="clip-list">
          {clips.length === 0 ? (
            <div className="list-empty">
              <div className="list-empty-title">
                {query || filter !== 'all' ? 'No matching clips' : 'Your synced clipboard is empty'}
              </div>
              <div className="list-empty-sub">
                Copy anything on Windows (auto-captured in background) or tap Capture on Android — links, code, colors, and text stay in their original format.
              </div>
            </div>
          ) : (
            clips.map(c => {
              const km = kindMeta(c.kind)
              const KindIcon = km.icon
              const isCopied = copiedId === c.id
              const DeviceIcon = c.device === 'Android' ? Smartphone : Laptop

              return (
                <article key={c.id} className={'clip-card' + (c.pinned ? ' pinned' : '')}>
                  <div className="clip-card-body" onClick={() => handleCopy(c)}>
                    {c.kind === 'link' ? (
                      <div className="clip-link-block">
                        <a
                          className="clip-link-anchor"
                          href={normalizeHref(c.content)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={e => e.stopPropagation()}
                        >
                          <span className="clip-link-host">{getHostname(c.content)}</span>
                          <ExternalLink size={13} strokeWidth={1.9} />
                        </a>
                        <div className="clip-link-url">{c.content}</div>
                      </div>
                    ) : c.kind === 'code' ? (
                      <pre className="clip-code-block"><code>{c.content}</code></pre>
                    ) : c.kind === 'color' ? (
                      <div className="clip-color-block">
                        <span className="clip-color-swatch" style={{ background: c.content }} />
                        <code className="clip-color-val">{c.content}</code>
                      </div>
                    ) : c.kind === 'email' ? (
                      <a className="clip-link-anchor" href={`mailto:${c.content}`} onClick={e => e.stopPropagation()}>
                        <span>{c.content}</span>
                      </a>
                    ) : c.kind === 'phone' ? (
                      <a className="clip-link-anchor" href={`tel:${c.content}`} onClick={e => e.stopPropagation()}>
                        <span>{c.content}</span>
                      </a>
                    ) : (
                      <div className="clip-text-block">{c.content}</div>
                    )}
                  </div>

                  <div className="clip-card-foot">
                    <div className="clip-meta">
                      <span className="clip-kind-tag">
                        <KindIcon size={11} strokeWidth={2} />
                        <span>{km.label}</span>
                      </span>
                      <span className="clip-device">
                        <DeviceIcon size={11} strokeWidth={1.9} />
                        <span>{c.device}</span>
                      </span>
                      <span className="clip-time">{shortDate(c.createdAt)}</span>
                    </div>

                    <div className="clip-actions">
                      <button
                        className={'clip-act-btn primary' + (isCopied ? ' done' : '')}
                        onClick={() => handleCopy(c)}
                        title="Copy to clipboard"
                      >
                        {isCopied ? <Check size={13} strokeWidth={2.3} /> : <Copy size={13} strokeWidth={1.9} />}
                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        className="clip-act-btn"
                        onClick={() => handlePromoteToNote(c)}
                        title="Save as full note"
                      >
                        <FilePlus2 size={13.5} strokeWidth={1.8} />
                      </button>
                      <button
                        className={'clip-act-btn' + (c.pinned ? ' on' : '')}
                        onClick={() => toggleClipPin(c.id)}
                        title={c.pinned ? 'Unpin' : 'Pin'}
                      >
                        <Pin size={13} strokeWidth={1.9} />
                      </button>
                      <button
                        className="clip-act-btn danger"
                        onClick={() => deleteClip(c.id)}
                        title="Delete clip"
                      >
                        <Trash2 size={13} strokeWidth={1.9} />
                      </button>
                    </div>
                  </div>
                </article>
              )
            })
          )}
        </div>
      </div>
    </section>
  )
}
