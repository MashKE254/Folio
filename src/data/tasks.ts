import * as Y from 'yjs'
import { getNoteDoc, updateNote } from './store'

export type ExtractedTask = {
  noteId: string
  noteTitle: string
  index: number
  text: string
  checked: boolean
}

function collectTaskItems(frag: Y.XmlFragment | Y.XmlElement, out: Y.XmlElement[]) {
  for (const child of frag.toArray()) {
    if (child instanceof Y.XmlElement) {
      if (child.nodeName === 'taskItem') out.push(child)
      collectTaskItems(child, out)
    }
  }
}

function extractOwnText(taskItem: Y.XmlElement): string {
  const parts: string[] = []
  for (const child of taskItem.toArray()) {
    if (child instanceof Y.XmlElement && child.nodeName === 'paragraph') {
      parts.push(child.toString().replace(/<[^>]+>/g, '').trim())
    }
  }
  return parts.join(' ').trim()
}

export async function extractTasksFromNote(noteId: string, noteTitle: string): Promise<ExtractedTask[]> {
  const { doc, ready } = getNoteDoc(noteId)
  await ready
  const frag = doc.getXmlFragment('content')
  const items: Y.XmlElement[] = []
  collectTaskItems(frag, items)
  return items
    .map((el, index) => ({
      noteId,
      noteTitle: noteTitle || 'Untitled',
      index,
      text: extractOwnText(el),
      checked: Boolean(el.getAttribute('checked')),
    }))
    .filter(t => t.text.length > 0)
}

export async function applyWidgetTaskToggle(noteId: string, taskIndex: number, checked: boolean) {
  const { doc, ready } = getNoteDoc(noteId)
  await ready
  const frag = doc.getXmlFragment('content')
  const items: Y.XmlElement[] = []
  collectTaskItems(frag, items)
  const target = items[taskIndex]
  if (!target) return

  doc.transact(() => {
    target.setAttribute('checked', checked as unknown as string)
  })

  // Recount open todos so the NoteList badge & To-Dos counter stay in sync immediately
  let openCount = 0
  for (const el of items) if (!el.getAttribute('checked')) openCount++
  updateNote(noteId, { todos: openCount }, true)
}
