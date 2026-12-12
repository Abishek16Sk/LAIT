import { useEffect, useRef, useState } from 'react'
import { ArrowUp, AudioLines, LoaderCircle, Mic, Paperclip, X } from 'lucide-react'
import { speakLaitText, stopLaitVoice } from '../services/speech'

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal: boolean }

type SpeechRecognitionEventLike = {
  results: ArrayLike<SpeechResult>
}

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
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

type VoiceReplyResult = string | { text: string; spoken?: string } | undefined

type ChatInputProps = {
  onSend: (message: string, options?: { liveVoice?: boolean }) => Promise<VoiceReplyResult> | VoiceReplyResult | void
  disabled?: boolean
}

export default function ChatInput({ onSend, disabled = false }: ChatInputProps) {
  const [message, setMessage] = useState('')
  const [voiceActive, setVoiceActive] = useState(false)
  const [voiceNotice, setVoiceNotice] = useState('')
  const [voiceMode, setVoiceMode] = useState(false)
  const [voiceStatus, setVoiceStatus] = useState('Listening…')
  const [voiceText, setVoiceText] = useState('')
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const bargeInRef = useRef<SpeechRecognitionLike | null>(null)
  const voiceModeRef = useRef(false)
  const processingVoiceRef = useRef(false)
  const turnSeqRef = useRef(0)
  const speakingStartedAtRef = useRef(0)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(180, Math.max(46, el.scrollHeight))}px`
  }, [message])

  const stopBargeInMonitor = () => {
    if (bargeInRef.current) {
      bargeInRef.current.onresult = null
      bargeInRef.current.onerror = null
      bargeInRef.current.onend = null
      try {
        bargeInRef.current.stop()
      } catch {
        // Ignore already-stopped recognition
      }
      bargeInRef.current = null
    }
  }

  const stopMainRecognition = () => {
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null
      recognitionRef.current.onerror = null
      recognitionRef.current.onend = null
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore already-stopped recognition
      }
      recognitionRef.current = null
    }
  }

  const startBargeInMonitor = (myTurnSeq: number) => {
    stopBargeInMonitor()
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition || !voiceModeRef.current || myTurnSeq !== turnSeqRef.current) return

    const monitor = new Recognition()
    monitor.lang = 'en-IN'
    monitor.continuous = true
    monitor.interimResults = true

    monitor.onresult = event => {
      if (!voiceModeRef.current || myTurnSeq !== turnSeqRef.current) return
      if (Date.now() - speakingStartedAtRef.current < 450) return

      const finalParts: string[] = []
      let interim = ''
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index]
        const text = result?.[0]?.transcript?.trim()
        if (!text) continue
        if (result.isFinal) finalParts.push(text)
        else interim = text
      }
      const finalTranscript = finalParts.join(' ').trim()
      const candidate = finalTranscript || interim
      if (!candidate) return

      const wordCount = candidate.split(/\s+/).filter(Boolean).length
      if (wordCount >= 2 || (finalTranscript && finalTranscript.length >= 4)) {
        interruptAndListen(finalTranscript && wordCount >= 3 ? finalTranscript : undefined)
      }
    }

    monitor.onerror = () => {
      if (bargeInRef.current === monitor) bargeInRef.current = null
    }
    monitor.onend = () => {
      if (bargeInRef.current === monitor) bargeInRef.current = null
    }

    bargeInRef.current = monitor
    try {
      monitor.start()
    } catch {
      if (bargeInRef.current === monitor) bargeInRef.current = null
    }
  }

  const submit = () => {
    if (!message.trim()) return
    void onSend(message.trim())
    setMessage('')
  }

  const runVoiceTurn = async (transcript: string) => {
    const myTurnSeq = ++turnSeqRef.current
    stopBargeInMonitor()
    setVoiceText(transcript)
    setVoiceStatus('Thinking…')
    try {
      const result = await onSend(transcript, { liveVoice: true })
      if (!voiceModeRef.current || myTurnSeq !== turnSeqRef.current) return

      const spokenText = typeof result === 'string'
        ? result
        : (result?.spoken || result?.text)

      if (spokenText) {
        setVoiceStatus('Generating LAIT voice…')
        const started = await speakLaitText(spokenText, {
          onStart: () => {
            if (!voiceModeRef.current || myTurnSeq !== turnSeqRef.current) return
            speakingStartedAtRef.current = Date.now()
            setVoiceStatus('Speaking…')
            startBargeInMonitor(myTurnSeq)
          },
          onEnd: () => {
            stopBargeInMonitor()
            if (!voiceModeRef.current || myTurnSeq !== turnSeqRef.current) return
            processingVoiceRef.current = false
            startListening(true)
          },
          onError: (msg) => {
            stopBargeInMonitor()
            if (!voiceModeRef.current || myTurnSeq !== turnSeqRef.current) return
            processingVoiceRef.current = false
            setVoiceStatus(msg)
          },
        })
        if (!started && voiceModeRef.current && myTurnSeq === turnSeqRef.current) {
          processingVoiceRef.current = false
        }
      } else {
        processingVoiceRef.current = false
        if (voiceModeRef.current && myTurnSeq === turnSeqRef.current) {
          setVoiceStatus('I could not answer that just now. Listening again…')
          startListening(true)
        }
      }
    } catch {
      processingVoiceRef.current = false
      if (voiceModeRef.current && myTurnSeq === turnSeqRef.current) {
        setVoiceStatus('LAIT is unavailable. Try again in a moment.')
        startListening(true)
      }
    }
  }

  const interruptAndListen = (prefillDoubt?: string) => {
    if (!voiceModeRef.current) return
    turnSeqRef.current += 1
    stopBargeInMonitor()
    stopMainRecognition()
    stopLaitVoice()
    setVoiceActive(false)
    if (prefillDoubt && prefillDoubt.trim()) {
      processingVoiceRef.current = true
      void runVoiceTurn(prefillDoubt.trim())
      return
    }
    processingVoiceRef.current = false
    setVoiceText('Interrupted — ask your doubt aloud…')
    startListening(true)
  }

  const startListening = (inVoiceMode: boolean) => {
    stopBargeInMonitor()
    stopMainRecognition()
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) {
      if (inVoiceMode) setVoiceStatus('Speech input is unavailable in this browser.')
      else setVoiceNotice('Speech input is unavailable in this browser.')
      return
    }
    const recognition = new Recognition()
    recognition.lang = 'en-IN'
    recognition.continuous = false
    recognition.interimResults = true
    recognition.onresult = event => {
      const finalParts: string[] = []
      let interim = ''
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index]
        const transcript = result?.[0]?.transcript?.trim()
        if (!transcript) continue
        if (result.isFinal) finalParts.push(transcript)
        else interim = transcript
      }
      const finalTranscript = finalParts.join(' ').trim()
      setVoiceText(finalTranscript || interim)
      if (finalTranscript && inVoiceMode && voiceModeRef.current && !processingVoiceRef.current) {
        processingVoiceRef.current = true
        recognition.stop()
        void runVoiceTurn(finalTranscript)
      } else if (finalTranscript && !inVoiceMode) {
        setMessage(current => [current.trim(), finalTranscript].filter(Boolean).join(' '))
      }
    }
    recognition.onerror = () => {
      recognitionRef.current = null
      setVoiceActive(false)
      if (inVoiceMode) setVoiceStatus('Microphone stopped. Check microphone access and try again.')
      else setVoiceNotice('Speech input stopped. Check microphone access and try again.')
    }
    recognition.onend = () => {
      recognitionRef.current = null
      setVoiceActive(false)
      if (inVoiceMode && voiceModeRef.current && !processingVoiceRef.current) {
        window.setTimeout(() => {
          if (voiceModeRef.current && !recognitionRef.current && !processingVoiceRef.current) startListening(true)
        }, 250)
      }
    }
    if (inVoiceMode) setVoiceStatus('Listening…')
    else setVoiceNotice('Listening…')
    setVoiceActive(true)
    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      setVoiceActive(false)
      if (inVoiceMode) setVoiceStatus('Could not start speech input. Check microphone access.')
      else setVoiceNotice('Could not start speech input. Check microphone access and try again.')
    }
  }

  const toggleDictation = () => {
    if (voiceActive) {
      recognitionRef.current?.stop()
      setVoiceActive(false)
      return
    }
    startListening(false)
  }

  const openVoiceMode = () => {
    turnSeqRef.current += 1
    stopBargeInMonitor()
    stopMainRecognition()
    stopLaitVoice()
    voiceModeRef.current = true
    processingVoiceRef.current = false
    setVoiceMode(true)
    setVoiceNotice('')
    setVoiceText('')
    startListening(true)
  }

  const closeVoiceMode = () => {
    turnSeqRef.current += 1
    voiceModeRef.current = false
    processingVoiceRef.current = false
    setVoiceMode(false)
    setVoiceActive(false)
    stopBargeInMonitor()
    stopMainRecognition()
    stopLaitVoice()
  }

  useEffect(() => () => {
    turnSeqRef.current += 1
    voiceModeRef.current = false
    stopBargeInMonitor()
    stopMainRecognition()
    stopLaitVoice()
  }, [])

  const isBusySpeaking =
    voiceStatus === 'Thinking…' ||
    voiceStatus === 'Generating LAIT voice…' ||
    voiceStatus === 'Speaking…'

  return <div className="composer-wrapper">
    <div className="composer">
      <textarea
        ref={textareaRef}
        value={message}
        onChange={event => setMessage(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            submit()
          }
        }}
        placeholder="Ask LAIT anything about your studies..."
        aria-label="Ask LAIT anything about your studies"
        rows={1}
        disabled={disabled}
      />
      <div className="composer-actions">
        <button className="composer-icon" title="Attachments" type="button"><Paperclip size={19} /></button>
        <div className="composer-right">
          <button className="composer-icon voice-mode-trigger" title="Start voice mode" type="button" onClick={openVoiceMode} disabled={disabled}>
            <AudioLines size={19} />
          </button>
          <button
            className={`composer-icon ${voiceActive && !voiceMode ? 'voice-active' : ''}`}
            title={voiceActive && !voiceMode ? 'Stop listening' : 'Speak your question'}
            type="button"
            onClick={toggleDictation}
            disabled={disabled || voiceMode}
          ><Mic size={19} /></button>
          <button className="send-button" type="button" onClick={submit} disabled={disabled || !message.trim()}><ArrowUp size={20} /></button>
        </div>
      </div>
    </div>
    {voiceNotice && <div className="voice-notice" role="status">{voiceNotice}</div>}
    {voiceMode && <div className="voice-mode-overlay" role="dialog" aria-modal="true" aria-label="LAIT voice mode">
      <section className={`voice-mode-panel ${voiceStatus === 'Thinking…' || voiceStatus === 'Generating LAIT voice…' ? 'voice-mode-thinking' : ''} ${voiceStatus === 'Speaking…' ? 'voice-mode-speaking' : ''}`}>
        <button className="voice-mode-close" type="button" onClick={closeVoiceMode} aria-label="Close voice mode"><X size={19} /></button>
        <span className="header-eyebrow">LAIT VOICE</span>
        <div className={`voice-orb ${voiceActive ? 'voice-orb-listening' : ''} ${voiceStatus === 'Thinking…' || voiceStatus === 'Generating LAIT voice…' ? 'voice-orb-thinking' : ''} ${voiceStatus === 'Speaking…' ? 'voice-orb-speaking' : ''}`}>
          {voiceStatus === 'Thinking…' || voiceStatus === 'Generating LAIT voice…' ? <LoaderCircle className="spin" size={31} /> : <AudioLines size={31} />}
        </div>
        <h2>{voiceStatus}</h2>
        <p>{voiceText || 'Speak naturally. Interrupt anytime with a doubt—your chat history stays connected.'}</p>
        {isBusySpeaking && (
          <button className="secondary-action voice-interrupt-btn" type="button" onClick={() => interruptAndListen()}>
            <Mic size={16} /> Interrupt &amp; ask a doubt
          </button>
        )}
        {!voiceActive && !isBusySpeaking && (
          <button className="secondary-action" type="button" onClick={() => startListening(true)}>
            <Mic size={16} /> Listen again
          </button>
        )}
        <button className="voice-end-button" type="button" onClick={closeVoiceMode}><X size={16} /> End voice chat</button>
      </section>
    </div>}
    <p className="composer-disclaimer">LAIT is your learning companion. Verify important academic information.</p>
  </div>
}
