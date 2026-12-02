
import { useRef, useState } from 'react'
import { ArrowUp, Mic, Paperclip } from 'lucide-react'

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
}

type ChatInputProps = {
  onSend: (message: string) => void
  disabled?: boolean
}

export default function ChatInput({ onSend, disabled = false }: ChatInputProps) {
  const [message, setMessage] = useState('')
  const [voiceActive, setVoiceActive] = useState(false)
  const [voiceNotice, setVoiceNotice] = useState('')
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)

  const submit = () => {
    if (!message.trim()) return
    onSend(message.trim())
    setMessage('')
  }

  const startVoice = () => {
    if (voiceActive) {
      recognitionRef.current?.stop()
      setVoiceActive(false)
      return
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) {
      setVoiceNotice('Speech input is unavailable in this browser.')
      return
    }
    const recognition = new Recognition()
    recognition.lang = 'en-IN'
    recognition.interimResults = false
    recognition.onresult = event => {
      const transcript = event.results[0]?.[0]?.transcript?.trim()
      if (transcript) setMessage(current => [current.trim(), transcript].filter(Boolean).join(' '))
    }
    recognition.onerror = () => {
      recognitionRef.current = null
      setVoiceActive(false)
      setVoiceNotice('Speech input stopped. Check microphone access and try again.')
    }
    recognition.onend = () => {
      recognitionRef.current = null
      setVoiceActive(false)
    }
    setVoiceNotice('Listening…')
    setVoiceActive(true)
    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      setVoiceActive(false)
      setVoiceNotice('Could not start speech input. Check microphone access and try again.')
    }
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
              title={voiceActive ? 'Stop listening' : 'Speak your question'}
              onClick={startVoice}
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
      {voiceNotice && <div className="voice-notice" role="status">{voiceNotice}</div>}
      <p className="composer-disclaimer">LAIT is your learning companion. Verify important academic information.</p>
    </div>
  )
}
