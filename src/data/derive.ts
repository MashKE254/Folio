import type { Node as PMNode } from '@tiptap/pm/model'
import { getSnapshot } from './store'

export type Derived = {
  title: string
  snippet: string
  text: string
  tags: string[]
  links: string[]
  todos: number
  thumb: string | null
}

const TAG_RE = /(?:^|[\s(])#([\p{L}\p{N}_\-/]{1,40})/gu

function blockText(node: PMNode): string {
  const byId = getSnapshot().byId
  return node
    .textBetween(0, node.content.size, ' ', leaf => {
      if (leaf.type.name === 'noteLink') {
        return byId.get(leaf.attrs.id)?.title || leaf.attrs.label || ''
      }
      return ''
    })
    .trim()
}

// Apple Notes style: first line is the title, the next lines are the preview.
export function derive(doc: PMNode): Derived {
  const blocks: string[] = []
  const links = new Set<string>()
  let todos = 0
  let thumb: string | null = null

  doc.descendants(node => {
    if (node.isTextblock) {
      const t = blockText(node)
      if (t) blocks.push(t)
      return false
    }
    if (node.type.name === 'taskItem' && !node.attrs.checked) todos++
    if (node.type.name === 'image' && !thumb && node.attrs.attId) thumb = node.attrs.attId
    return true
  })
  doc.descendants(node => {
    if (node.type.name === 'noteLink' && node.attrs.id) links.add(node.attrs.id)
  })

  const text = blocks.join('\n').slice(0, 20000)
  const tags = new Set<string>()
  for (const m of text.matchAll(TAG_RE)) tags.add(m[1].toLowerCase())

  return {
    title: (blocks[0] ?? '').slice(0, 120),
    snippet: blocks.slice(1).join(' ').slice(0, 200),
    text,
    tags: [...tags].sort(),
    links: [...links],
    todos,
    thumb,
  }
}
