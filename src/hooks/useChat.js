import { createContext, useContext } from 'react'

// The one conversation with AI Aditya, shared by the chat widget and the Talk page.
// Provided by components/ChatProvider.jsx.
export const ChatContext = createContext(null)

export function useChat() {
  const chat = useContext(ChatContext)
  if (!chat) throw new Error('useChat must be used inside <ChatProvider>')
  return chat
}
