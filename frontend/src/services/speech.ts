const preferredVoicePattern = /female|woman|samantha|zira|aria|jenny|heera|veena|priya|kalpana|neerja|lekha|sangeeta|sonia|kavya|anuja|raveena/i

export function selectLaitVoice(voices: SpeechSynthesisVoice[]) {
  const english = voices.filter(voice => voice.lang.toLowerCase().startsWith('en'))
  const indianEnglish = english.filter(voice => voice.lang.toLowerCase().includes('en-in'))
  return indianEnglish.find(voice => preferredVoicePattern.test(voice.name))
    ?? english.find(voice => preferredVoicePattern.test(voice.name))
    ?? indianEnglish[0]
    ?? english[0]
    ?? voices[0]
    ?? null
}

export function cleanSpeechText(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\$\$?([\s\S]*?)\$\$?/g, '$1')
    .replace(/[`*_#>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function speakLaitText(text: string, onEnd?: () => void) {
  if (!('speechSynthesis' in window)) return false
  const utterance = new SpeechSynthesisUtterance(cleanSpeechText(text))
  utterance.voice = selectLaitVoice(window.speechSynthesis.getVoices())
  utterance.lang = utterance.voice?.lang || 'en-IN'
  utterance.rate = 0.94
  utterance.pitch = 1.08
  if (onEnd) utterance.onend = onEnd
  window.speechSynthesis.speak(utterance)
  return true
}
