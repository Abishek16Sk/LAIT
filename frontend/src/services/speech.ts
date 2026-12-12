import { synthesizeLaitVoiceAudio } from './api'

export type SpeakLaitOptions = {
  onStart?: () => void
  onEnd?: () => void
  onError?: (message: string) => void
}

let activeAudio: HTMLAudioElement | null = null
let activeObjectUrl: string | null = null
let activeAbortController: AbortController | null = null
let playbackSequence = 0

function releaseActiveResources() {
  if (activeAbortController) {
    activeAbortController.abort()
    activeAbortController = null
  }
  if (activeAudio) {
    activeAudio.onended = null
    activeAudio.onerror = null
    activeAudio.pause()
    activeAudio.src = ''
    activeAudio = null
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl)
    activeObjectUrl = null
  }
}

export function stopLaitVoice() {
  playbackSequence += 1
  releaseActiveResources()
}

export function cleanSpeechText(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, ' Code example shown on screen. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1 over $2')
    .replace(/\\(?:boldsymbol|mathbf|mathrm|mathit|mathbb|text)\s*\{([^{}]+)\}/g, '$1')
    .replace(/\$\$?([\s\S]*?)\$\$?/g, '$1')
    .replace(/[`*_#>|{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function speakLaitText(
  text: string,
  optionsOrOnEnd?: SpeakLaitOptions | (() => void),
): Promise<boolean> {
  const options: SpeakLaitOptions = typeof optionsOrOnEnd === 'function'
    ? { onEnd: optionsOrOnEnd }
    : (optionsOrOnEnd ?? {})

  stopLaitVoice()
  const seq = playbackSequence
  const spoken = cleanSpeechText(text)
  if (!spoken) {
    options.onError?.('Nothing to read aloud.')
    return false
  }

  const controller = new AbortController()
  activeAbortController = controller

  try {
    const audioBlob = await synthesizeLaitVoiceAudio(spoken, controller.signal)
    if (seq !== playbackSequence) return false

    const objectUrl = URL.createObjectURL(audioBlob)
    const audio = new Audio(objectUrl)
    activeObjectUrl = objectUrl
    activeAudio = audio
    activeAbortController = null

    audio.onended = () => {
      if (seq !== playbackSequence) return
      releaseActiveResources()
      options.onEnd?.()
    }
    audio.onerror = () => {
      if (seq !== playbackSequence) return
      releaseActiveResources()
      options.onError?.('Could not play LAIT voice audio in this browser.')
    }

    await audio.play()
    if (seq !== playbackSequence) return false
    options.onStart?.()
    return true
  } catch (cause) {
    if (controller.signal.aborted || seq !== playbackSequence) return false
    releaseActiveResources()
    const message = cause instanceof Error ? cause.message : 'LAIT voice is unavailable.'
    options.onError?.(message)
    return false
  }
}
