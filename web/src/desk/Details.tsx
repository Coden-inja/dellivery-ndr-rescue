import type { OpenParcel, TmsView } from '../api.ts'
import { describeTmsEvent, describeWrite, LANGUAGES, nameDate, nameReason, nameTime, nameTmsEvent, nameWrite } from './names.ts'

type Step = { at: string; by: 'us' | 'tms'; title: string; detail: string }

const WRITE_STATES = { pending: 'Not confirmed yet, we keep trying', done: '', rejected: 'The TMS refused this' }

export function Details({ open, tms }: { open: OpenParcel; tms: TmsView | undefined }) {
  const { parcel } = open
  const address = tms?.address ?? parcel.address
  return (
    <aside className="details">
      <h2>Parcel</h2>
      <dl>
        <dt>Problem</dt><dd>{nameReason(parcel.reasonCode)}</dd>
        <dt>New day</dt><dd>{tms?.nextAttempt ? `${nameDate(tms.nextAttempt.date)}, ${tms.nextAttempt.slot}` : 'Not set'}</dd>
        <dt>Phone</dt><dd>{parcel.phone}</dd>
        <dt>Address</dt><dd>{[address.line1, address.landmark, address.city, address.pincode].filter(Boolean).join(', ')}</dd>
        <dt>To pay</dt><dd>{parcel.codAmount > 0 ? `₹${parcel.codAmount.toLocaleString('en-IN')}` : 'Nothing'}{tms?.paymentMode === 'PREPAID_PENDING' && ', payment link sent'}</dd>
        <dt>Language</dt><dd>{LANGUAGES[parcel.tmsLanguage ?? ''] ?? 'Not known'}</dd>
      </dl>
      <h2>Timeline</h2>
      <ol className="steps">
        {findSteps(open, tms).map((step, index) => (
          <li key={index} className={step.by}>
            <b>{step.title}</b>
            {step.detail && <span>{step.detail}</span>}
            <time>{nameTime(step.at)}</time>
          </li>
        ))}
      </ol>
      {!tms && <p className="details-wait">Asking the TMS for its part…</p>}
    </aside>
  )
}

// What the TMS says happened and what we did, in one line of time.
function findSteps({ messages, writes }: OpenParcel, tms: TmsView | undefined): Step[] {
  const fromTms = (tms?.timeline ?? []).map((happened): Step => (
    { at: happened.at, by: 'tms', title: nameTmsEvent(happened.event), detail: describeTmsEvent(happened) }
  ))
  const fromUs = writes.map((write): Step => (
    { at: write.createdAt, by: 'us', title: nameWrite(write.action), detail: [describeWrite(write), WRITE_STATES[write.state]].filter(Boolean).join('. ') }
  ))
  const firstMessage = messages.slice(0, 1).map((message): Step => (
    { at: message.sentAt, by: 'us', title: 'First message sent', detail: '' }
  ))
  return [...fromTms, ...firstMessage, ...fromUs].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}
