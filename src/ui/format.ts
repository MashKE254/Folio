import type { NoteMeta } from '../data/store'

const DAY = 864e5
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

export function shortDate(t: number) {
  const today = startOfDay(Date.now())
  if (t >= today) return new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (t >= today - DAY) return 'Yesterday'
  if (t >= today - 6 * DAY) return new Date(t).toLocaleDateString(undefined, { weekday: 'long' })
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'numeric', year: '2-digit' })
}

export function longDate(t: number) {
  const d = new Date(t)
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })} at ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

export function groupByDate(notes: NoteMeta[]): { label: string; notes: NoteMeta[] }[] {
  const today = startOfDay(Date.now())
  const groups = new Map<string, NoteMeta[]>()
  const order: string[] = []
  const add = (label: string, n: NoteMeta) => {
    if (!groups.has(label)) { groups.set(label, []); order.push(label) }
    groups.get(label)!.push(n)
  }
  for (const n of notes) {
    const t = n.updatedAt
    if (t >= today) add('Today', n)
    else if (t >= today - DAY) add('Yesterday', n)
    else if (t >= today - 7 * DAY) add('Previous 7 Days', n)
    else if (t >= today - 30 * DAY) add('Previous 30 Days', n)
    else {
      const d = new Date(t)
      const sameYear = d.getFullYear() === new Date().getFullYear()
      add(sameYear ? d.toLocaleDateString(undefined, { month: 'long' }) : String(d.getFullYear()), n)
    }
  }
  return order.map(label => ({ label, notes: groups.get(label)! }))
}

export const COLORS: { id: string | null; label: string }[] = [
  { id: null, label: 'None' },
  { id: 'red', label: 'Red' },
  { id: 'orange', label: 'Orange' },
  { id: 'yellow', label: 'Yellow' },
  { id: 'green', label: 'Green' },
  { id: 'blue', label: 'Blue' },
  { id: 'purple', label: 'Purple' },
  { id: 'gray', label: 'Gray' },
]
