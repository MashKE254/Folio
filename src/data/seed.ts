import { createFolder, createNote, getSnapshot, seeds, updateNote } from './store'

const SEED_FLAG = 'notes-seeded-v1'

export function ensureWelcomeNotes(): string | null {
  if (localStorage.getItem(SEED_FLAG)) return null
  const snap = getSnapshot()
  if (snap.notes.length > 0 || snap.folders.length > 0) {
    localStorage.setItem(SEED_FLAG, '1')
    return null
  }
  localStorage.setItem(SEED_FLAG, '1')

  const personalId = createFolder('Personal')
  const workId = createFolder('Work')
  createFolder('Projects', workId)

  const clipId = createNote(personalId)
  const guideId = createNote(personalId)
  const ideasId = createNote(workId)

  const now = Date.now()

  // 1. Clipboard Inbox note
  seeds.set(clipId, [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Clipboard Inbox' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Tap ' },
        { type: 'text', marks: [{ type: 'bold' }], text: 'Quick Paste' },
        { type: 'text', text: ' (or press ' },
        { type: 'text', marks: [{ type: 'code' }], text: 'Ctrl+Shift+V' },
        { type: 'text', text: ') to drop links, snippets, and copied text here across devices. #inbox' },
      ],
    },
  ])
  updateNote(clipId, {
    title: 'Clipboard Inbox',
    snippet: 'Tap Quick Paste (or press Ctrl+Shift+V) to drop links, snippets, and copied text here across devices.',
    text: 'Clipboard Inbox\nTap Quick Paste (or press Ctrl+Shift+V) to drop links, snippets, and copied text here across devices. #inbox',
    tags: ['inbox'],
    pinned: true,
    color: 'yellow',
    updatedAt: now - 1000 * 60 * 12,
  })

  // 2. Project ideas note (linked from Welcome note to show backlinks!)
  seeds.set(ideasId, [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Weekend Checklist' }] },
    {
      type: 'taskList',
      content: [
        { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Set up Supabase sync keys' }] }] },
        { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Pick up coffee beans' }] }] },
        { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Try the new notes editor' }] }] },
      ],
    },
    { type: 'paragraph', content: [{ type: 'text', text: '#todo #personal' }] },
  ])
  updateNote(ideasId, {
    title: 'Weekend Checklist',
    snippet: 'Set up Supabase sync keys · Pick up coffee beans',
    text: 'Weekend Checklist\nSet up Supabase sync keys\nPick up coffee beans\nTry the new notes editor\n#todo #personal',
    tags: ['personal', 'todo'],
    todos: 2,
    reminderAt: now + 1000 * 60 * 60 * 24,
    updatedAt: now - 1000 * 60 * 45,
  })

  // 3. Welcome note showcasing every block type
  seeds.set(guideId, [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Welcome to Notes' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Fast, clean, offline-first notes. Type ' },
        { type: 'text', marks: [{ type: 'code' }], text: '/' },
        { type: 'text', text: ' anywhere for blocks, ' },
        { type: 'text', marks: [{ type: 'code' }], text: '[[' },
        { type: 'text', text: ' to link notes like ' },
        { type: 'noteLink', attrs: { id: ideasId, label: 'Weekend Checklist' } },
        { type: 'text', text: ', or drag the handle on the left of any block to reorder. #getting-started' },
      ],
    },
    {
      type: 'callout',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', marks: [{ type: 'bold' }], text: 'Tip: ' },
            { type: 'text', text: 'Select any text for quick formatting, press ' },
            { type: 'text', marks: [{ type: 'code' }], text: 'Ctrl+K' },
            { type: 'text', text: ' to jump to any note, or paste / drop images and files directly in.' },
          ],
        },
      ],
    },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Try these blocks' }] },
    {
      type: 'taskList',
      content: [
        { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rich text with zero visible Markdown' }] }] },
        { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Open the toggle below or edit the table' }] }] },
      ],
    },
    {
      type: 'details',
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'Keyboard shortcuts' }] },
        {
          type: 'detailsContent',
          content: [
            {
              type: 'bulletList',
              content: [
                { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'code' }], text: 'Ctrl+N' }, { type: 'text', text: ' — New note' }] }] },
                { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'code' }], text: 'Ctrl+K' }, { type: 'text', text: ' — Quick jump & search' }] }] },
                { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'code' }], text: 'Ctrl+Shift+L' }, { type: 'text', text: ' — Checklist' }] }] },
                { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'code' }], text: 'Ctrl+Shift+V' }, { type: 'text', text: ' — Paste clipboard to Inbox' }] }] },
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Shortcut' }] }] },
            { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Result' }] }] },
          ],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'code' }], text: '/table' }] }] },
            { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Insert an editable table' }] }] },
          ],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'code' }], text: '[[' }] }] },
            { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Link to another note with backlinks' }] }] },
          ],
        },
      ],
    },
  ])
  updateNote(guideId, {
    title: 'Welcome to Notes',
    snippet: 'Fast, clean, offline-first notes. Type / anywhere for blocks, [[ to link notes…',
    text: 'Welcome to Notes\nFast, clean, offline-first notes. Type / anywhere for blocks, [[ to link notes like Weekend Checklist, or drag the handle on the left of any block to reorder. #getting-started',
    tags: ['getting-started'],
    links: [ideasId],
    todos: 1,
    pinned: true,
    updatedAt: now,
  })

  return guideId
}
