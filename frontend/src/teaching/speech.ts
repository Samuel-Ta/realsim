// Speaking a line aloud with the browser's voice, resolving when it's done (or after a reading-time
// safety net, since speech events can go missing). Muted: just the reading time.

export function readingMs(text: string) {
  return Math.max(1400, text.split(/\s+/).length * 340)
}

export function speak(text: string, muted: boolean, stillCurrent: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const reading = readingMs(text)
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
    if (!text.trim()) return resolve()
    if (muted || !synth || !stillCurrent()) {
      setTimeout(resolve, reading)
      return
    }
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 1.03
    const done = setTimeout(resolve, reading * 2 + 2000)
    u.onend = () => {
      clearTimeout(done)
      resolve()
    }
    u.onerror = () => {
      clearTimeout(done)
      setTimeout(resolve, reading)
    }
    synth.cancel()
    synth.speak(u)
  })
}

export function hush() {
  if (typeof window !== 'undefined') window.speechSynthesis?.cancel()
}
