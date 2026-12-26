import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

type PromptOpts = {
  title: string
  placeholder?: string
  initial?: string
  confirmLabel?: string
  inputType?: string
  danger?: boolean
  message?: string
  confirmOnly?: boolean
}

type ActiveDialog = (PromptOpts & { resolve: (val: string | null) => void }) | null

let active: ActiveDialog = null
const ls = new Set<() => void>()
const set = (d: ActiveDialog) => { active = d; ls.forEach(l => l()) }

export function askInput(opts: PromptOpts): Promise<string | null> {
  return new Promise(resolve => set({ ...opts, resolve }))
}

export function askConfirm(opts: Omit<PromptOpts, 'placeholder' | 'initial' | 'inputType'>): Promise<boolean> {
  return new Promise(resolve =>
    set({ ...opts, confirmOnly: true, resolve: v => resolve(v !== null) }),
  )
}

export function DialogHost() {
  const d = useSyncExternalStore(cb => { ls.add(cb); return () => { ls.delete(cb) } }, () => active)
  const [val, setVal] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!d) return
    setVal(d.initial ?? '')
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [d])

  useEffect(() => {
    if (!d) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { d.resolve(null); set(null) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [d])

  if (!d) return null
  const close = (result: string | null) => { d.resolve(result); set(null) }

  return (
    <div className="dialog-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(null) }}>
      <form
        className="dialog"
        onSubmit={e => {
          e.preventDefault()
          if (d.confirmOnly) close('ok')
          else if (val.trim()) close(val.trim())
        }}
      >
        <div className="dialog-title">{d.title}</div>
        {d.message && <div className="dialog-msg">{d.message}</div>}
        {!d.confirmOnly && (
          <input
            ref={inputRef}
            className="dialog-input"
            type={d.inputType ?? 'text'}
            placeholder={d.placeholder}
            value={val}
            onChange={e => setVal(e.target.value)}
          />
        )}
        <div className="dialog-actions">
          <button type="button" className="btn-ghost" onClick={() => close(null)}>Cancel</button>
          <button type="submit" className={d.danger ? 'btn-danger' : 'btn-primary'}>
            {d.confirmLabel ?? 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}
