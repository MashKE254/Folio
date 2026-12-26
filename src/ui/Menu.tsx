import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { COLORS } from './format'

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>
export type MenuItem =
  | { label: string; icon?: Icon; onClick?: () => void; danger?: boolean; checked?: boolean; sub?: () => MenuItem[]; disabled?: boolean }
  | { sep: true }
  | { colors: string | null; onPick: (c: string | null) => void }

type MenuState = { x: number; y: number; items: MenuItem[]; title?: string } | null
let menu: MenuState = null
const ls = new Set<() => void>()
const set = (m: MenuState) => { menu = m; ls.forEach(l => l()) }

export function openMenu(x: number, y: number, items: MenuItem[], title?: string) { set({ x, y, items, title }) }
export function openMenuAt(el: Element, items: MenuItem[], title?: string) {
  const r = el.getBoundingClientRect()
  openMenu(r.right, r.bottom + 4, items, title)
}
export const closeMenu = () => set(null)

export function MenuHost({ sheet }: { sheet: boolean }) {
  const m = useSyncExternalStore(cb => { ls.add(cb); return () => { ls.delete(cb) } }, () => menu)
  const [stack, setStack] = useState<{ items: MenuItem[]; title?: string }[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })

  useEffect(() => { setStack(m ? [{ items: m.items, title: m.title }] : []) }, [m])
  useEffect(() => {
    if (!m) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMenu() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [m])
  useLayoutEffect(() => {
    if (!m || sheet || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    let left = m.x, top = m.y
    if (left + r.width > innerWidth - 8) left = Math.max(8, m.x - r.width)
    if (top + r.height > innerHeight - 8) top = Math.max(8, innerHeight - r.height - 8)
    setPos({ left, top })
  }, [m, stack, sheet])

  if (!m || !stack.length) return null
  const level = stack[stack.length - 1]

  const body = (
    <>
      {(level.title || stack.length > 1) && (
        <div className="menu-title">
          {stack.length > 1 && <button className="menu-back" onClick={() => setStack(s => s.slice(0, -1))}><ChevronLeft size={16} /></button>}
          {level.title}
        </div>
      )}
      {level.items.map((it, i) => {
        if ('sep' in it) return <div key={i} className="menu-sep" />
        if ('colors' in it) return (
          <div key={i} className="menu-colors">
            {COLORS.map(c => (
              <button key={c.label} title={c.label} className={`swatch sw-${c.id ?? 'none'}` + (it.colors === c.id ? ' on' : '')}
                onClick={() => { it.onPick(c.id); closeMenu() }} />
            ))}
          </div>
        )
        const Ico = it.icon
        return (
          <button key={i} disabled={it.disabled} className={'menu-item' + (it.danger ? ' danger' : '')}
            onClick={() => {
              if (it.sub) setStack(s => [...s, { items: it.sub!(), title: it.label }])
              else { closeMenu(); it.onClick?.() }
            }}>
            <span className="menu-icon">{it.checked ? <Check size={16} /> : Ico ? <Ico size={16} strokeWidth={1.8} /> : null}</span>
            <span className="menu-label">{it.label}</span>
            {it.sub && <ChevronRight size={14} className="menu-chev" />}
          </button>
        )
      })}
    </>
  )

  return (
    <div className={'menu-backdrop' + (sheet ? ' sheet' : '')} onMouseDown={e => { if (e.target === e.currentTarget) closeMenu() }}
      onContextMenu={e => { e.preventDefault(); closeMenu() }}>
      {sheet
        ? <div className="action-sheet" ref={ref}>{body}<button className="sheet-cancel" onClick={closeMenu}>Cancel</button></div>
        : <div className="menu" ref={ref} style={pos}>{body}</div>}
    </div>
  )
}
