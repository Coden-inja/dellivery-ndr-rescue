import type { Numbers } from '../api.ts'

export function NumbersBar({ numbers, isOffline }: { numbers: Numbers; isOffline: boolean }) {
  const { contacted, resolved, booked, medianMinutes } = numbers
  const bookedPart = contacted ? `${Math.round((booked / contacted) * 100)}%` : '–'
  return (
    <dl className="numbers">
      <div><dt>Contacted</dt><dd>{contacted.toLocaleString('en-IN')}</dd></div>
      <div><dt>Resolved</dt><dd>{resolved.toLocaleString('en-IN')}</dd></div>
      <div><dt>Marked for redelivery</dt><dd>{bookedPart} <small>{booked} of {contacted}</small></dd></div>
      <div><dt>Usual time to resolve</dt><dd>{nameMinutes(medianMinutes)}</dd></div>
      {isOffline && <p role="status">No connection. These numbers are old.</p>}
    </dl>
  )
}

function nameMinutes(minutes: number | null) {
  if (minutes === null) return '–'
  if (minutes < 1) return 'under 1 min'
  return minutes < 90 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(1)} h`
}
