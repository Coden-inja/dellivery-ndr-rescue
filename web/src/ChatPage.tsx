import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, getChat, sendMessage, type CustomerChat, type Message } from './api.ts'
import './chat.css'
import { Snow } from './Snow.tsx'
import { WORDS } from './words.ts'

const CHECK_EVERY_MS = 4_000

type Outgoing = { text: string; state: 'sending' | 'failed'; messagesBefore: number }

export function ChatPage({ chatId }: { chatId: string }) {
  const [chat, setChat] = useState<CustomerChat>()
  const [isMissing, setIsMissing] = useState(false)
  const [outgoing, setOutgoing] = useState<Outgoing>()
  const [typed, setTyped] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const isSending = outgoing?.state === 'sending'

  // Our team can write at any time, so the page keeps asking. It pauses while a message
  // is on its way, or that message would show up twice.
  useEffect(() => {
    if (isSending || isMissing) return
    let isCurrent = true

    async function refresh() {
      try {
        const latest = await getChat(chatId)
        if (isCurrent) setChat(latest)
      } catch (error) {
        const isGone = error instanceof ApiError && error.status === 404
        if (isCurrent && isGone) setIsMissing(true)
      }
    }

    refresh()
    const timer = setInterval(refresh, CHECK_EVERY_MS)
    return () => {
      isCurrent = false
      clearInterval(timer)
    }
  }, [chatId, isSending, isMissing])

  const messageCount = chat?.messages.length
  useEffect(() => {
    const isFirstLook = messageCount === 1 && !outgoing
    if (isFirstLook) return
    end.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messageCount, outgoing])

  // On a bad network the message can arrive while our "ok" gets lost. The next check finds it.
  const newMessages = chat?.messages.slice(outgoing?.messagesBefore) ?? []
  const hasArrivedAnyway = outgoing?.state === 'failed' && newMessages.some(message => message.sender === 'customer')
  if (hasArrivedAnyway) setOutgoing(undefined)

  async function send(text: string) {
    const messagesBefore = chat?.messages.length ?? 0
    setOutgoing({ text, state: 'sending', messagesBefore })
    try {
      await sendMessage(chatId, text)
      setChat(await getChat(chatId))
      setOutgoing(undefined)
    } catch {
      setOutgoing({ text, state: 'failed', messagesBefore })
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const text = typed.trim()
    if (!text || isSending) return
    setTyped('')
    send(text)
  }

  if (isMissing) return <Notice text="We can't find this chat. Please open the link from our message again." />
  if (!chat) return <Notice text="Finding your parcel…" />

  const words = WORDS[chat.language]
  return (
    <>
      <Snow />
      <main className="chat" lang={chat.language === 'hinglish' ? 'hi-Latn' : chat.language}>
        <header className="chat-top">
          <img src="/santa-face.png" alt="" />
          <div>
            <h1>Dellivery</h1>
            <p>{words.parcel.replace('[BRAND]', chat.brand)} · {chat.awb}</p>
          </div>
        </header>

        <div className="chat-messages" role="log">
          <img className="chat-hello" src="/at-the-door.webp" alt="" />
          {chat.messages.map(message => <Line key={message.id} message={message} teamName={words.team} />)}
          {outgoing && <p className="line customer">{outgoing.text}</p>}
          {isSending && <TypingDots />}
          {outgoing?.state === 'failed' && (
            <p className="chat-failed" role="alert">
              {words.failed} <button onClick={() => send(outgoing.text)}>{words.again}</button>
            </p>
          )}
          <div ref={end} />
        </div>

        <footer className="chat-bottom">
          {!outgoing && (
            <div className="choices">
              {chat.choices.map(choice => (
                <button key={choice} className="choice" onClick={() => send(choice)}>{choice}</button>
              ))}
            </div>
          )}
          <form className="chat-form" onSubmit={submit}>
            <input value={typed} onChange={event => setTyped(event.target.value)} placeholder={words.write} aria-label={words.write} maxLength={2000} />
            <button aria-label={words.send} disabled={!typed.trim() || isSending}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
          </form>
          <p className="chat-stop">{words.stop}</p>
        </footer>
      </main>
    </>
  )
}

function Line({ message, teamName }: { message: Message; teamName: string }) {
  return (
    <p className={`line ${message.sender}`}>
      {message.sender === 'desk' && <strong>{teamName}</strong>}
      <TextWithLinks text={message.text} />
    </p>
  )
}

// Splitting on a pattern in brackets keeps the links in the list, at every odd place.
function TextWithLinks({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/\S+)/)
  return parts.map((part, index) => {
    const isLink = index % 2 === 1
    return isLink ? <a key={index} href={part} target="_blank" rel="noreferrer">{part}</a> : part
  })
}

function TypingDots() {
  return <div className="dots" aria-label="…"><i /><i /><i /></div>
}

function Notice({ text }: { text: string }) {
  return (
    <main className="chat-notice">
      <img src="/santa-face.png" alt="" />
      <p>{text}</p>
    </main>
  )
}
