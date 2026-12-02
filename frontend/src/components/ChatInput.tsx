
import { useState } from 'react'
import { ArrowUp, Mic, Paperclip } from 'lucide-react'

type ChatInputProps = {
  onSend: (message: string) => void
  disabled?: boolean
}

export default function ChatInput({ onSend, disabled = false }: ChatInputProps) {
  const [message, setMessage] = useState('')
  const [voiceActive, setVoiceActive] = useState(false)

  const submit = () => {
    if (!message.trim()) return
    onSend(message.trim())
    setMessage('')
  }

  return (
    <div className="composer-wrapper">
      <div className="composer">
        <textarea
          value={message}
          onChange={e => setMessage(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder="Ask LAIT anything about your studies..."
          rows={1}
          disabled={disabled}
        />
        <div className="composer-actions">
          <button className="composer-icon" title="Attachments">
            <Paperclip size={19} />
          </button>
          <div className="composer-right">
            <button
              className={`composer-icon ${voiceActive ? 'voice-active' : ''}`}
              title="Voice interaction"
              onClick={() => setVoiceActive(!voiceActive)}
              disabled={disabled}
            >
              <Mic size={19} />
            </button>
            <button className="send-button" onClick={submit} disabled={disabled || !message.trim()}>
              <ArrowUp size={20} />
            </button>
          </div>
        </div>
      </div>
      {voiceActive && <div className="voice-notice">Voice interaction will be available in the next integration phase.</div>}
      <p className="composer-disclaimer">LAIT is your learning companion. Verify important academic information.</p>
    </div>
  )
}
