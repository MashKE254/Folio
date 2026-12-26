import { Node, Extension, mergeAttributes, type Editor, type Range } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import Suggestion, { type SuggestionOptions } from '@tiptap/suggestion'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import { attachmentURL, getAttachment, formatBytes, saveAttachment } from '../data/attachments'
import { getSnapshot, createNote, updateNote, seeds } from '../data/store'
import { suggestionRenderer, type SuggestItem } from './SuggestionList'
import { slashItems } from './slashItems'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: { toggleCallout: () => ReturnType }
    noteLink: { insertNoteLink: (attrs: { id: string; label: string }) => ReturnType }
  }
}

// ---------- open-note bridge (editor → app) ----------
let openNoteHandler: (id: string) => void = () => {}
export const setOpenNoteHandler = (fn: (id: string) => void) => { openNoteHandler = fn }

// ---------- images stored as local attachments ----------
export const AttachmentImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      attId: {
        default: null,
        parseHTML: el => el.getAttribute('data-att'),
        renderHTML: a => (a.attId ? { 'data-att': a.attId } : {}),
      },
    }
  },
  addNodeView() {
    return ({ node }) => {
      const wrap = document.createElement('div')
      wrap.className = 'note-img-wrap'
      const img = document.createElement('img')
      img.className = 'note-img'
      img.alt = node.attrs.alt ?? ''
      wrap.append(img)
      const load = (n: PMNode) => {
        if (n.attrs.attId) attachmentURL(n.attrs.attId).then(u => { if (u) img.src = u; else wrap.classList.add('missing') })
        else if (n.attrs.src) img.src = n.attrs.src
      }
      load(node)
      return {
        dom: wrap,
        update: n => { if (n.type.name !== 'image') return false; load(n); return true },
      }
    }
  },
}).configure({ inline: false, allowBase64: true })

// ---------- generic file attachment ----------
export const FileAttachment = Node.create({
  name: 'fileAttachment',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { attId: { default: null }, name: { default: 'file' }, size: { default: 0 }, mime: { default: '' } }
  },
  parseHTML() { return [{ tag: 'div[data-file]' }] },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-file': '' })] },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div')
      dom.className = 'file-chip'
      dom.contentEditable = 'false'
      const ext = (node.attrs.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()
      dom.innerHTML = `<span class="file-ext"></span><span class="file-meta"><span class="file-name"></span><span class="file-size"></span></span>`
      dom.querySelector('.file-ext')!.textContent = ext
      dom.querySelector('.file-name')!.textContent = node.attrs.name
      dom.querySelector('.file-size')!.textContent = formatBytes(node.attrs.size)
      dom.addEventListener('click', async () => {
        const rec = await getAttachment(node.attrs.attId)
        if (!rec) return alert('This file is not available on this device yet.')
        const url = URL.createObjectURL(rec.blob)
        const a = document.createElement('a')
        a.href = url; a.download = rec.name; a.target = '_blank'
        if (rec.type.startsWith('image/') || rec.type === 'application/pdf') a.removeAttribute('download')
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
      })
      return { dom }
    }
  },
})

// ---------- callout block ----------
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'paragraph+',
  defining: true,
  parseHTML() { return [{ tag: 'div[data-callout]' }] },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-callout': '', class: 'callout' }), 0] },
  addCommands() {
    return { toggleCallout: () => ({ commands }) => commands.toggleWrap(this.name) }
  },
})

// ---------- [[note links]] ----------
export const NoteLink = Node.create({
  name: 'noteLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() { return { id: { default: null }, label: { default: '' } } },
  parseHTML() { return [{ tag: 'span[data-note-link]' }] },
  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-note-link': node.attrs.id, class: 'note-link' }), node.attrs.label]
  },
  renderText({ node }) { return node.attrs.label },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('span')
      dom.className = 'note-link'
      const meta = getSnapshot().byId.get(node.attrs.id)
      dom.textContent = meta?.title || node.attrs.label || 'Untitled'
      if (!meta || meta.deletedAt) dom.classList.add('broken')
      dom.addEventListener('click', e => { e.preventDefault(); if (meta && !meta.deletedAt) openNoteHandler(node.attrs.id) })
      return { dom }
    }
  },
  addCommands() {
    return {
      insertNoteLink: attrs => ({ chain }) =>
        chain().insertContent([{ type: this.name, attrs }, { type: 'text', text: ' ' }]).run(),
    }
  },
})

// ---------- #tag highlighting ----------
const TAG_RE = /(^|[\s(])(#[\p{L}\p{N}_\-/]{1,40})/gu
export const TagHighlight = Extension.create({
  name: 'tagHighlight',
  addProseMirrorPlugins() {
    const find = (doc: PMNode) => {
      const decos: Decoration[] = []
      doc.descendants((node, pos) => {
        if (!node.isText || !node.text) return
        if (node.marks.some(m => m.type.name === 'code' || m.type.name === 'link')) return
        for (const m of node.text.matchAll(TAG_RE)) {
          const start = pos + m.index! + m[1].length
          decos.push(Decoration.inline(start, start + m[2].length, { class: 'tag-inline' }))
        }
      })
      return DecorationSet.create(doc, decos)
    }
    return [new Plugin({
      key: new PluginKey('tagHighlight'),
      state: {
        init: (_, { doc }) => find(doc),
        apply: (tr, old) => (tr.docChanged ? find(tr.doc) : old),
      },
      props: { decorations(state) { return this.getState(state) } },
    })]
  },
})

// ---------- slash command menu ----------
export const SlashCommand = Extension.create({
  name: 'slashCommand',
  addProseMirrorPlugins() {
    return [Suggestion<SuggestItem, SuggestItem>({
      editor: this.editor,
      pluginKey: new PluginKey('slash'),
      char: '/',
      allowSpaces: false,
      startOfLine: false,
      allow: ({ state, range }) => {
        const $from = state.doc.resolve(range.from)
        return $from.parent.type.name !== 'codeBlock'
      },
      items: ({ query }) => {
        const q = query.toLowerCase()
        return slashItems.filter(i => !q || i.title.toLowerCase().includes(q) || i.keywords?.some(k => k.includes(q))).slice(0, 20)
      },
      command: ({ editor, range, props }) => props.run?.(editor, range),
      render: suggestionRenderer('Blocks'),
    } as SuggestionOptions<SuggestItem, SuggestItem>)]
  },
})

// ---------- [[ link suggestions ----------
export const NoteLinkSuggest = Extension.create<{ currentId: string }>({
  name: 'noteLinkSuggest',
  addOptions() { return { currentId: '' } },
  addProseMirrorPlugins() {
    const currentId = this.options.currentId
    return [Suggestion<SuggestItem, SuggestItem>({
      editor: this.editor,
      pluginKey: new PluginKey('noteLinkSuggest'),
      char: '[[',
      allowSpaces: true,
      startOfLine: false,
      items: ({ query }) => {
        const q = query.toLowerCase().trim()
        const notes = getSnapshot().notes
          .filter(n => !n.deletedAt && n.id !== currentId && n.title)
          .filter(n => !q || n.title.toLowerCase().includes(q))
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 8)
        const items: SuggestItem[] = notes.map(n => ({ id: n.id, title: n.title, subtitle: n.snippet, icon: 'note' }))
        if (q && !notes.some(n => n.title.toLowerCase() === q)) items.push({ id: '__new__', title: `Create “${query.trim()}”`, icon: 'plus', query: query.trim() })
        return items
      },
      command: ({ editor, range, props }) => {
        if (props.id === '__new__') {
          const title = props.query!
          const id = createNote(getSnapshot().byId.get(currentId)?.folderId ?? null)
          seeds.set(id, [{ type: 'paragraph', content: [{ type: 'text', text: title }] }])
          updateNote(id, { title, text: title })
          editor.chain().focus().deleteRange(range).insertNoteLink({ id, label: title }).run()
          return
        }
        editor.chain().focus().deleteRange(range).insertNoteLink({ id: props.id!, label: props.title }).run()
      },
      render: suggestionRenderer('Link to note'),
    } as SuggestionOptions<SuggestItem, SuggestItem>)]
  },
})

// ---------- extra shortcuts ----------
export const Shortcuts = Extension.create({
  name: 'notesShortcuts',
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-l': () => this.editor.commands.toggleTaskList(),
      'Mod-Shift-t': () => this.editor.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    }
  },
})

// ---------- file insertion (paste, drop, picker) ----------
export async function insertFiles(editor: Editor, files: File[], pos?: number) {
  for (const file of files) {
    const attId = await saveAttachment(file)
    const node = file.type.startsWith('image/')
      ? { type: 'image', attrs: { attId, alt: file.name } }
      : { type: 'fileAttachment', attrs: { attId, name: file.name, size: file.size, mime: file.type } }
    const chain = editor.chain().focus()
    if (pos != null) chain.insertContentAt(pos, node)
    else chain.insertContent(node)
    chain.run()
    pos = undefined
  }
}

export function pickFiles(accept = '*/*', capture?: boolean): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = true
    if (capture) input.setAttribute('capture', 'environment')
    input.onchange = () => resolve([...(input.files ?? [])])
    input.click()
  })
}

export type { Range }
