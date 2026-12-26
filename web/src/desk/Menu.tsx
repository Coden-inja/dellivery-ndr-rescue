import type { Numbers, ParcelFilter } from '../api.ts'
import { STATUSES } from './names.ts'

type MenuProps = { numbers: Numbers; filter: ParcelFilter; onChange: (filter: ParcelFilter) => void }

export function Menu({ numbers, filter, onChange }: MenuProps) {
  const total = Object.values(numbers.byStatus).reduce((sum, count) => sum + count, 0)
  return (
    <nav className="menu">
      <p className="menu-brand"><img src="/santa-face.png" alt="" /> Dellivery desk</p>
      <input
        type="search"
        value={filter.search}
        onChange={event => onChange({ status: null, search: event.target.value, page: 1 })}
        placeholder="Name, phone, AWB"
        aria-label="Search by name, phone or AWB"
      />
      <button aria-pressed={filter.status === null} onClick={() => onChange({ ...filter, status: null, page: 1 })}>
        All parcels <small>{total.toLocaleString('en-IN')}</small>
      </button>
      {STATUSES.map(({ status, name, color }) => (
        <button key={status} aria-pressed={filter.status === status} onClick={() => onChange({ ...filter, status, page: 1 })}>
          <i style={{ background: color }} /> {name} <small>{(numbers.byStatus[status] ?? 0).toLocaleString('en-IN')}</small>
        </button>
      ))}
    </nav>
  )
}
