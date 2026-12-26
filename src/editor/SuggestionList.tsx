import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ComponentType } from 'react'
import { ReactRenderer, type Editor, type Range } from '@tiptap/react'
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion'
import { computePosition, flip, offset, shift } from '@floating-ui/dom'
import { FileText, Plus } from 'lucide-react'

export type SuggestItem = {
  id?: string
  title: string
  subtitle?: string
  icon?: ComponentType<{ size?: number; strokeWidth?: number }> | 'note' | 'plus'
  keywords?: string[]
  query?: string
  run?: (editor: Editor, range: Range) => void
}

type ListProps = SuggestionProps<SuggestItem, SuggestItem> & { heading: string }
type ListHandle = { onKeyDown: (e: KeyboardEvent) => boolean }

const List = forwardRef<ListHandle, ListProps>(function List({ items, command, heading }, ref) {
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => setActive(0), [items])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  useImperativeHandle(ref, () => ({
    onKeyDown: e => {
      if (!items.length) return false
      if (e.key === 'ArrowDown') { setActive(a => (a + 1) % items.length); return true }
      if (e.key === 'ArrowUp') { setActive(a => (a - 1 + items.length) % items.length); return true }
      if (e.key === 'Enter' || e.key === 'Tab') { command(items[active]); return true }
      return false
    },
  }), [items, active, command])

  if (!items.length) return <div className="suggest-empty">No results</div>
  return (
    <div ref={listRef} className="suggest-list" onMouseDown={e => e.preventDefault()}>
      <div className="suggest-heading">{heading}</div>
      {items.map((it, i) => {
        const Icon = it.icon === 'note' ? FileText : it.icon === 'plus' ? Plus : it.icon
        return (
          <button key={(it.id ?? '') + it.title} data-i={i} className={'suggest-item' + (i === active ? ' active' : '')}
            onMouseEnter={() => setActive(i)} onClick={() => command(it)}>
            {Icon && <span className="suggest-icon"><Icon size={16} strokeWidth={1.8} /></span>}
            <span className="suggest-text">
              <span className="suggest-title">{it.title}</span>
              {it.subtitle && <span className="suggest-sub">{it.subtitle}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
})

export function suggestionRenderer(heading: string) {
  return () => {
    let comp: ReactRenderer<ListHandle, ListProps> | null = null
    let el: HTMLElement | null = null

    const place = (rect?: (() => DOMRect | null) | null) => {
      const r = rect?.()
      if (!r || !el) return
      computePosition({ getBoundingClientRect: () => r }, el, {
        strategy: 'fixed',
        placement: 'bottom-start',
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
      }).then(({ x, y }) => { if (el) Object.assign(el.style, { left: `${x}px`, top: `${y}px` }) })
    }
    const destroy = () => { el?.remove(); comp?.destroy(); el = null; comp = null }

    return {
      onStart: (props: SuggestionProps<SuggestItem, SuggestItem>) => {
        comp = new ReactRenderer(List, { props: { ...props, heading }, editor: props.editor })
        el = comp.element as HTMLElement
        el.className = 'suggest-pop'
        el.style.position = 'fixed'
        document.body.appendChild(el)
        place(props.clientRect)
      },
      onUpdate: (props: SuggestionProps<SuggestItem, SuggestItem>) => {
        comp?.updateProps({ ...props, heading })
        place(props.clientRect)
      },
      onKeyDown: ({ event }: SuggestionKeyDownProps) => {
        if (event.key === 'Escape') { destroy(); return true }
        return comp?.ref?.onKeyDown(event) ?? false
      },
      onExit: destroy,
    }
  }
}
