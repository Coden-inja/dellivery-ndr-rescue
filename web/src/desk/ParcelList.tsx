import type { Parcel, ParcelFilter } from '../api.ts'
import { Avatar } from './Avatar.tsx'
import { nameAge, nameReason, STATUSES } from './names.ts'

type ParcelListProps = {
  list: { parcels: Parcel[]; pages: number }
  filter: ParcelFilter
  selectedId: string | undefined
  onSelect: (id: string) => void
  onPage: (page: number) => void
}

export function ParcelList({ list, filter, selectedId, onSelect, onPage }: ParcelListProps) {
  const title = STATUSES.find(({ status }) => status === filter.status)?.name ?? 'All parcels'
  return (
    <section className="list">
      <h2>{title}</h2>
      <div className="list-rows">
        {list.parcels.length === 0 && <p className="list-empty">No parcels here.</p>}
        {list.parcels.map(parcel => (
          <Row key={parcel.id} parcel={parcel} isSelected={parcel.id === selectedId} onSelect={onSelect} />
        ))}
      </div>
      {list.pages > 1 && (
        <footer className="list-pages">
          <button className="button" disabled={filter.page <= 1} onClick={() => onPage(filter.page - 1)}>Newer</button>
          {filter.page} of {list.pages}
          <button className="button" disabled={filter.page >= list.pages} onClick={() => onPage(filter.page + 1)}>Older</button>
        </footer>
      )}
    </section>
  )
}

function Row({ parcel, isSelected, onSelect }: { parcel: Parcel; isSelected: boolean; onSelect: (id: string) => void }) {
  const status = STATUSES.find(({ status }) => status === parcel.status)!
  return (
    <button className="row" aria-pressed={isSelected} onClick={() => onSelect(parcel.id)}>
      <Avatar name={parcel.customerName} />
      <span className="row-top"><span>{parcel.brand}</span> <span>{parcel.awb}</span></span>
      <span className="row-name"><b>{parcel.customerName}</b> <time>{nameAge(parcel.lastMessageAt ?? parcel.failedAt)}</time></span>
      <span className="row-text">{parcel.lastMessage ?? 'No messages yet'}</span>
      <span className="row-tags">
        <span className="tag"><i style={{ background: status.color }} />{status.name}</span>
        <span className="tag">{nameReason(parcel.reasonCode)}</span>
      </span>
    </button>
  )
}
