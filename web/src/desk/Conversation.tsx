import { useEffect, useRef, useState, type FormEvent } from 'react'
import { giveBack, sendAsDesk, startChat, takeOver, type Message, type OpenParcel } from '../api.ts'
import { Avatar } from './Avatar.tsx'
import { nameTime } from './names.ts'

type ConversationProps = {
  open: OpenParcel
  problem: string
  run: (action: () => Promise<unknown>) => Promise<boolean>
}

export function Conversation({ open: { parcel, messages }, problem, run }: ConversationProps) {
  const { chatId, customerName, status } = parcel
  const firstName = customerName.split(' ')[0]
  const isOurs = parcel.handledBy === 'desk'
  const isStopped = status === 'stopped'

  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView()
  }, [messages.length])

  return (
    <section className="talk">
      <header className="talk-top">
        <Avatar name={customerName} />
        <div>
          <h2>{customerName}</h2>
          <p>{parcel.brand} · {parcel.awb}</p>
        </div>
        {chatId && <a className="button" href={`/chat/${chatId}`} target="_blank">Customer's page</a>}
        {chatId && !isStopped && (isOurs
          ? <button className="button" onClick={() => run(() => giveBack(chatId))}>Give back to agent</button>
          : <button className="button primary" onClick={() => run(() => takeOver(chatId))}>Take over</button>)}
      </header>

      <div className="talk-messages">
        {messages.map(message => <Bubble key={message.id} message={message} customerName={customerName} />)}
        <div ref={end} />
      </div>

      <footer className="talk-bottom">
        {problem && <p className="talk-problem" role="alert">{problem}</p>}
        {!chatId && (
          <p>Nobody has written to {firstName} yet. <button className="button primary" onClick={() => run(() => startChat(parcel.id))}>Start chat</button></p>
        )}
        {isStopped && <p>{firstName} said STOP, so we stay quiet.</p>}
        {chatId && !isStopped && !isOurs && <p>The agent is answering {firstName}. Take over to write yourself.</p>}
        {chatId && !isStopped && isOurs && <Writer firstName={firstName} onSend={text => run(() => sendAsDesk(chatId, text))} />}
      </footer>
    </section>
  )
}

function Bubble({ message, customerName }: { message: Message; customerName: string }) {
  const senders = { customer: customerName, agent: 'Agent', desk: 'Our team' }
  return (
    <div className={`talk-bubble ${message.sender}`}>
      <p>{message.text}</p>
      <small>{senders[message.sender]}, {nameTime(message.sentAt)}</small>
    </div>
  )
}

function Writer({ firstName, onSend }: { firstName: string | undefined; onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [isSending, setIsSending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setIsSending(true)
    const isSent = await onSend(text.trim())
    if (isSent) setText('')
    setIsSending(false)
  }

  return (
    <form className="writer" onSubmit={submit}>
      <input value={text} onChange={event => setText(event.target.value)} placeholder={`Write to ${firstName}`} aria-label={`Write to ${firstName}`} maxLength={2000} autoFocus />
      <button className="button primary" disabled={!text.trim() || isSending}>Send</button>
    </form>
  )
}
