import type { Extensions } from '@tiptap/core'
import type * as Y from 'yjs'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table'
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details'
import { Placeholder } from '@tiptap/extensions'
import Collaboration from '@tiptap/extension-collaboration'
import {
  AttachmentImage, FileAttachment, Callout, NoteLink, TagHighlight, SlashCommand, NoteLinkSuggest, Shortcuts,
} from './extensions'

export function buildExtensions(doc: Y.Doc, noteId: string): Extensions {
  return [
    StarterKit.configure({
      undoRedo: false, // Yjs provides undo/redo
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: true, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } },
    }),
    Highlight,
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRow, TableHeader, TableCell,
    Details.configure({ persist: true, HTMLAttributes: { class: 'toggle' } }),
    DetailsSummary, DetailsContent,
    AttachmentImage, FileAttachment, Callout, NoteLink, TagHighlight, Shortcuts,
    SlashCommand,
    NoteLinkSuggest.configure({ currentId: noteId }),
    Placeholder.configure({
      includeChildren: true,
      placeholder: ({ node, pos, editor }) => {
        if (pos === 0 && node.type.name !== 'detailsSummary') return 'Title'
        if (node.type.name === 'detailsSummary') return 'Toggle heading'
        return editor.state.doc.childCount <= 2 ? "Start writing, or type '/' for blocks" : ''
      },
    }),
    Collaboration.configure({ document: doc, field: 'content' }),
  ]
}
