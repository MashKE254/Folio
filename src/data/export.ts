import * as Y from 'yjs'
import { getNoteDoc, getSnapshot, type NoteMeta } from './store'
import { getVaultKey } from './crypto'
import { showToast } from './clipboard'

function xmlTextToMarkdown(node: Y.XmlText): string {
  const deltas = node.toDelta() as { insert: string | Record<string, unknown>; attributes?: Record<string, unknown> }[]
  let out = ''
  for (const d of deltas) {
    if (typeof d.insert !== 'string') continue
    let s = d.insert
    const a = d.attributes ?? {}
    if (a.code) s = `\`${s}\``
    if (a.bold) s = `**${s}**`
    if (a.italic) s = `*${s}*`
    if (a.strike) s = `~~${s}~~`
    if (a.highlight) s = `==${s}==`
    if (a.link && typeof a.link === 'object' && 'href' in a.link) {
      s = `[${s}](${String((a.link as { href: string }).href)})`
    }
    out += s
  }
  return out
}

function inlineChildren(el: Y.XmlElement, byId: Map<string, NoteMeta>): string {
  let out = ''
  for (const child of el.toArray()) {
    if (child instanceof Y.XmlText) {
      out += xmlTextToMarkdown(child)
    } else if (child instanceof Y.XmlElement) {
      if (child.nodeName === 'noteLink') {
        const id = child.getAttribute('id')
        const label = (id && byId.get(id)?.title) || child.getAttribute('label') || 'Untitled'
        out += `[[${label}]]`
      } else if (child.nodeName === 'hardBreak') {
        out += '  \n'
      } else {
        out += inlineChildren(child, byId)
      }
    }
  }
  return out
}

function blockToMarkdown(node: Y.XmlElement | Y.XmlText, byId: Map<string, NoteMeta>, indent = ''): string {
  if (node instanceof Y.XmlText) return xmlTextToMarkdown(node)
  const name = node.nodeName
  const kids = node.toArray() as (Y.XmlElement | Y.XmlText)[]

  switch (name) {
    case 'heading': {
      const level = Number(node.getAttribute('level')) || 1
      return `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${inlineChildren(node, byId)}`
    }
    case 'paragraph':
      return inlineChildren(node, byId)
    case 'blockquote':
      return kids.map(c => blockToMarkdown(c, byId)).join('\n').split('\n').map(l => `> ${l}`).join('\n')
    case 'callout':
      return `> [!NOTE]\n` + kids.map(c => blockToMarkdown(c, byId)).join('\n').split('\n').map(l => `> ${l}`).join('\n')
    case 'codeBlock':
      return '```\n' + kids.map(c => (c instanceof Y.XmlText ? c.toString() : '')).join('') + '\n```'
    case 'horizontalRule':
      return '---'
    case 'bulletList':
      return kids.map(li => {
        if (!(li instanceof Y.XmlElement)) return ''
        const parts = (li.toArray() as (Y.XmlElement | Y.XmlText)[]).map(c => blockToMarkdown(c, byId, indent + '  '))
        return `${indent}- ${parts[0] ?? ''}` + (parts.length > 1 ? '\n' + parts.slice(1).join('\n') : '')
      }).join('\n')
    case 'orderedList':
      return kids.map((li, idx) => {
        if (!(li instanceof Y.XmlElement)) return ''
        const parts = (li.toArray() as (Y.XmlElement | Y.XmlText)[]).map(c => blockToMarkdown(c, byId, indent + '   '))
        return `${indent}${idx + 1}. ${parts[0] ?? ''}` + (parts.length > 1 ? '\n' + parts.slice(1).join('\n') : '')
      }).join('\n')
    case 'taskList':
      return kids.map(li => {
        if (!(li instanceof Y.XmlElement)) return ''
        const checked = li.getAttribute('checked') ? 'x' : ' '
        const parts = (li.toArray() as (Y.XmlElement | Y.XmlText)[]).map(c => blockToMarkdown(c, byId, indent + '  '))
        return `${indent}- [${checked}] ${parts[0] ?? ''}` + (parts.length > 1 ? '\n' + parts.slice(1).join('\n') : '')
      }).join('\n')
    case 'details': {
      const summary = kids.find(k => k instanceof Y.XmlElement && k.nodeName === 'detailsSummary') as Y.XmlElement | undefined
      const content = kids.find(k => k instanceof Y.XmlElement && k.nodeName === 'detailsContent') as Y.XmlElement | undefined
      const title = summary ? inlineChildren(summary, byId) : 'Details'
      const body = content
        ? (content.toArray() as (Y.XmlElement | Y.XmlText)[]).map(c => blockToMarkdown(c, byId)).join('\n\n')
        : ''
      return `<details>\n<summary>${title}</summary>\n\n${body}\n</details>`
    }
    case 'table': {
      const rows = kids.filter(k => k instanceof Y.XmlElement && k.nodeName === 'tableRow') as Y.XmlElement[]
      const matrix = rows.map(r =>
        (r.toArray() as Y.XmlElement[]).map(cell =>
          (cell.toArray() as (Y.XmlElement | Y.XmlText)[]).map(c => blockToMarkdown(c, byId)).join(' ').replace(/\|/g, '\\|'),
        ),
      )
      if (!matrix.length) return ''
      const cols = Math.max(...matrix.map(r => r.length))
      const pad = (r: string[]) => Array.from({ length: cols }, (_, i) => r[i] ?? '')
      const head = '| ' + pad(matrix[0]).join(' | ') + ' |'
      const sep = '| ' + Array.from({ length: cols }, () => '---').join(' | ') + ' |'
      const rest = matrix.slice(1).map(r => '| ' + pad(r).join(' | ') + ' |')
      return [head, sep, ...rest].join('\n')
    }
    case 'image':
      return `![${node.getAttribute('alt') || 'image'}](attachment:${node.getAttribute('attId') || ''})`
    case 'fileAttachment':
      return `[📎 ${node.getAttribute('name') || 'file'}](attachment:${node.getAttribute('attId') || ''})`
    default:
      return kids.map(c => blockToMarkdown(c, byId)).join('\n')
  }
}

export async function noteToMarkdown(note: NoteMeta): Promise<string> {
  const snap = getSnapshot()
  const folderName = note.folderId ? snap.folders.find(f => f.id === note.folderId)?.name : null
  const { doc, ready } = getNoteDoc(note.id)
  await ready
  const frag = doc.getXmlFragment('content')
  const blocks = (frag.toArray() as (Y.XmlElement | Y.XmlText)[])
    .map(b => blockToMarkdown(b, snap.byId))
    .filter(s => s.trim().length > 0)

  const fm: string[] = [
    '---',
    `title: ${JSON.stringify(note.title || 'Untitled')}`,
    ...(folderName ? [`folder: ${JSON.stringify(folderName)}`] : []),
    ...(note.tags.length ? [`tags: [${note.tags.map(t => JSON.stringify(t)).join(', ')}]`] : []),
    ...(note.pinned ? ['pinned: true'] : []),
    ...(note.locked ? ['locked: true'] : []),
    ...(note.reminderAt ? [`reminder: ${new Date(note.reminderAt).toISOString()}`] : []),
    `created: ${new Date(note.createdAt || Date.now()).toISOString()}`,
    `updated: ${new Date(note.updatedAt || Date.now()).toISOString()}`,
    '---',
    '',
  ]

  return fm.join('\n') + blocks.join('\n\n') + '\n'
}

function safeFileName(name: string) {
  return (name || 'Untitled').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80) || 'Untitled'
}

function triggerDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function exportSingleNoteMarkdown(note: NoteMeta) {
  if (note.locked && !getVaultKey()) {
    showToast('Unlock the vault first to export locked notes')
    return
  }
  const md = await noteToMarkdown(note)
  triggerDownload(`${safeFileName(note.title)}.md`, md)
  showToast(`Exported “${note.title || 'Untitled'}.md”`)
}

// Writes an Obsidian-compatible folder hierarchy to disk (on Windows/Chrome/Edge),
// or downloads a single timestamped Markdown backup bundle on platforms without directory access.
export async function exportAllNotesMarkdown() {
  const snap = getSnapshot()
  const active = snap.notes.filter(n => !n.deletedAt)
  const exportable = active.filter(n => !n.locked || Boolean(getVaultKey()))
  const skippedLocked = active.length - exportable.length

  if (!exportable.length) {
    showToast(skippedLocked ? 'Unlock your vault to export locked notes' : 'No notes to export')
    return
  }

  const folderMap = new Map(snap.folders.map(f => [f.id, f]))
  const folderPath = (fid: string | null): string[] => {
    const segs: string[] = []
    let cur = fid
    while (cur && folderMap.has(cur)) {
      const f = folderMap.get(cur)!
      segs.unshift(safeFileName(f.name))
      cur = f.parentId
    }
    return segs
  }

  type DirHandle = {
    getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirHandle>
    getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
      createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>
    }>
  }

  const win = window as unknown as { showDirectoryPicker?: (opts?: { mode?: string }) => Promise<DirHandle> }
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const root = await win.showDirectoryPicker({ mode: 'readwrite' })
      const usedNames = new Set<string>()
      for (const n of exportable) {
        let dir = root
        const segs = folderPath(n.folderId)
        for (const s of segs) dir = await dir.getDirectoryHandle(s, { create: true })
        let base = safeFileName(n.title)
        let key = `${segs.join('/')}/${base}`.toLowerCase()
        let i = 2
        while (usedNames.has(key)) {
          base = `${safeFileName(n.title)} (${i++})`
          key = `${segs.join('/')}/${base}`.toLowerCase()
        }
        usedNames.add(key)
        const fh = await dir.getFileHandle(`${base}.md`, { create: true })
        const writable = await fh.createWritable()
        await writable.write(await noteToMarkdown(n))
        await writable.close()
      }
      showToast(
        `Backed up ${exportable.length} Markdown ${exportable.length === 1 ? 'note' : 'notes'}`
        + (skippedLocked ? ` (${skippedLocked} locked skipped)` : ''),
      )
      return
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return
    }
  }

  // Fallback: combined Markdown archive download
  const parts: string[] = []
  for (const n of exportable) {
    parts.push(await noteToMarkdown(n))
  }
  const stamp = new Date().toISOString().slice(0, 10)
  triggerDownload(`Folio-Backup-${stamp}.md`, parts.join('\n\n<!-- ======================================== -->\n\n'))
  showToast(`Downloaded backup (${exportable.length} notes)`)
}
