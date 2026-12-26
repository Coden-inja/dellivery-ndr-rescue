import { useEffect, useState } from 'react'
import { ApiError, getNumbers, listParcels, type Numbers, type Parcel, type ParcelFilter } from '../api.ts'
import './desk.css'
import { Login } from './Login.tsx'
import { Menu } from './Menu.tsx'
import { NumbersBar } from './NumbersBar.tsx'
import { OpenParcelView } from './OpenParcelView.tsx'
import { ParcelList } from './ParcelList.tsx'

const CHECK_EVERY_MS = 5_000

type Access = 'checking' | 'open' | 'locked'

export function Desk() {
  const [access, setAccess] = useState<Access>('checking')
  const [isOffline, setIsOffline] = useState(false)
  const [filter, setFilter] = useState<ParcelFilter>({ status: null, search: '', page: 1 })
  const [numbers, setNumbers] = useState<Numbers>()
  const [list, setList] = useState<{ parcels: Parcel[]; pages: number }>()
  const [selectedId, setSelectedId] = useState<string>()

  useEffect(() => {
    if (access === 'locked') return
    let isCurrent = true

    async function refresh() {
      try {
        const [latestNumbers, latestList] = await Promise.all([getNumbers(), listParcels(filter)])
        if (!isCurrent) return
        setNumbers(latestNumbers)
        setList(latestList)
        setAccess('open')
        setIsOffline(false)
      } catch (error) {
        if (!isCurrent) return
        const isLoggedOut = error instanceof ApiError && error.status === 401
        if (isLoggedOut) setAccess('locked')
        else setIsOffline(true)
      }
    }

    refresh()
    const timer = setInterval(refresh, CHECK_EVERY_MS)
    return () => {
      isCurrent = false
      clearInterval(timer)
    }
  }, [access, filter])

  if (access === 'locked') return <Login onSuccess={() => setAccess('checking')} />
  if (!numbers || !list) return <p className="desk-wait">{isOffline ? "The server doesn't answer. Trying again…" : 'Opening the desk…'}</p>

  return (
    <div className="console">
      <Menu numbers={numbers} filter={filter} onChange={setFilter} />
      <NumbersBar numbers={numbers} isOffline={isOffline} />
      <ParcelList list={list} filter={filter} selectedId={selectedId} onSelect={setSelectedId} onPage={page => setFilter({ ...filter, page })} />
      {selectedId
        ? <OpenParcelView key={selectedId} parcelId={selectedId} />
        : <p className="desk-empty">Pick a parcel to read its chat.</p>}
    </div>
  )
}
