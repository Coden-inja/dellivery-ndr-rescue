import { createRoot } from 'react-dom/client'
import { ChatPage } from './ChatPage.tsx'
import { Desk } from './desk/Desk.tsx'

const path = window.location.pathname
const chatId = path.match(/^\/chat\/([^/]+)\/?$/)?.[1]

createRoot(document.getElementById('root')!).render(chatId ? <ChatPage chatId={chatId} /> : <Desk />)
