// Speaking a line aloud with the browser's voice, resolving when it's done (or after a reading-time
// safety net, since speech events can go missing). Muted: just the reading time.
//
// While a line is spoken, `mouth` follows it word by word and letter by letter (open on a/o, rounded on
// o/u, closed on m/b/p), so the tutor's lips move with what she says. When the voice gives no word
// timings (or the sound is muted) the same shapes are paced at reading speed instead.

export function readingMs(text: string) {
  return Math.max(1400, text.split(/\s+/).length * 340)
}

/** The tutor's mouth right now: how open (0 to 1) and how rounded (0 to 1). Read every frame by the model. */
export const mouth = { open: 0, round: 0, active: false }

type Shape = [open: number, round: number]
function shapeOf(ch: string): Shape {
  switch (ch.toLowerCase()) {
    case 'a':
      return [0.95, 0.05]
    case 'o':
      return [0.8, 0.75]
    case 'u':
    case 'w':
      return [0.45, 0.95]
    case 'e':
      return [0.6, 0]
    case 'i':
    case 'y':
      return [0.45, 0]
    case 'm':
    case 'b':
    case 'p':
      return [0, 0.1]
    case 'f':
    case 'v':
      return [0.15, 0]
    default:
      return /[a-z]/i.test(ch) ? [0.32, 0.1] : [0, 0]
  }
}

// a queue of mouth shapes with the time each one starts; one animation loop eases towards the current one
let queue: { at: number; shape: Shape }[] = []
let loop = 0
const LETTER_MS = 62

function run() {
  if (loop) return
  const step = () => {
    const now = performance.now()
    while (queue.length > 1 && queue[1].at <= now) queue.shift()
    const target: Shape = queue.length && queue[0].at <= now ? queue[0].shape : [0, 0]
    mouth.open += (target[0] - mouth.open) * 0.35
    mouth.round += (target[1] - mouth.round) * 0.3
    if (!mouth.active && queue.length === 0 && mouth.open < 0.01) {
      mouth.open = 0
      loop = 0
      return
    }
    if (queue.length === 1 && queue[0].at + LETTER_MS * 2 < now) queue = []
    loop = requestAnimationFrame(step)
  }
  loop = requestAnimationFrame(step)
}

/** Queue the shapes of one word, starting now, then a closed mouth after it. */
function sayWord(word: string, start = performance.now(), letterMs = LETTER_MS) {
  const letters = word.replace(/[^a-z]/gi, '').split('')
  queue = queue.filter((q) => q.at < start)
  letters.forEach((ch, i) => queue.push({ at: start + i * letterMs, shape: shapeOf(ch) }))
  queue.push({ at: start + letters.length * letterMs, shape: [0.05, 0] })
  run()
}

/** Pace a whole line at reading speed (no word timings from the voice, or muted). */
function sayLine(text: string, totalMs: number) {
  const words = text.split(/\s+/).filter(Boolean)
  if (!words.length) return
  const per = totalMs / words.length
  const t0 = performance.now()
  queue = []
  words.forEach((w, i) => {
    const letters = w.replace(/[^a-z]/gi, '').length || 1
    sayWord(w, t0 + i * per, Math.min(LETTER_MS * 1.4, (per * 0.8) / letters))
  })
}

function stopMouth() {
  mouth.active = false
  queue = []
  wordTimers.forEach(clearTimeout)
  wordTimers = []
  run()
}

// word-by-word callbacks (for captions) when the voice gives no timings, or the sound is off
let wordTimers: ReturnType<typeof setTimeout>[] = []
function paceWords(text: string, totalMs: number, onWord?: (charIndex: number) => void) {
  if (!onWord) return
  const starts: number[] = []
  const re = /\S+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) starts.push(m.index)
  const per = totalMs / Math.max(1, starts.length)
  starts.forEach((ci, i) => wordTimers.push(setTimeout(() => onWord(ci), i * per)))
}

// the most natural English voice the browser offers
let chosen: SpeechSynthesisVoice | null = null
function pickVoice(synth: SpeechSynthesis) {
  if (chosen) return chosen
  const en = synth.getVoices().filter((v) => /^en[-_]/i.test(v.lang))
  for (const p of [/natural/i, /neural/i, /Google UK English Male/i, /Google US English/i, /Daniel/i, /Samantha/i]) {
    const v = en.find((x) => p.test(x.name))
    if (v) return (chosen = v)
  }
  return (chosen = en[0] ?? null)
}

// ---------- the natural voice (Piper on our backend), with the browser's voice as the fallback ----------
let neural: 'unknown' | 'yes' | 'no' = 'unknown'
const clips = new Map<string, Promise<Blob | null>>()
let playing: HTMLAudioElement | null = null
let audioCtx: AudioContext | null = null
const lipLevel = { rms: 0 }

function fetchClip(text: string): Promise<Blob | null> {
  if (neural === 'no') return Promise.resolve(null)
  const key = text.trim()
  let p = clips.get(key)
  if (!p) {
    p = fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: key }) })
      .then(async (r) => {
        if (!r.ok) {
          if (r.status === 503 || r.status === 404) neural = 'no'
          return null
        }
        neural = 'yes'
        return await r.blob()
      })
      .catch(() => {
        neural = 'no'
        return null
      })
    clips.set(key, p)
  }
  return p
}

/** Fetch a line's audio ahead of time, so the next shot starts without a pause. */
export function prefetchSpeech(text: string) {
  if (text.trim()) void fetchClip(text)
}

function wordStarts(text: string) {
  const out: { at: number; ci: number }[] = []
  const re = /\S+/g
  let m: RegExpExecArray | null
  let chars = 0
  const total = text.replace(/\s+/g, '').length || 1
  while ((m = re.exec(text))) {
    out.push({ at: chars / total, ci: m.index })
    chars += m[0].length
  }
  return out
}

/** Play a clip: lips follow the letters and the sound's loudness, captions follow the words (spread by length). */
function playClip(blob: Blob, text: string, stillCurrent: () => boolean, onWord?: (charIndex: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const a = new Audio(url)
    playing = a
    let analyser: AnalyserNode | null = null
    try {
      audioCtx ??= new AudioContext()
      const src = audioCtx.createMediaElementSource(a)
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 512
      src.connect(analyser)
      analyser.connect(audioCtx.destination)
      if (audioCtx.state === 'suspended') void audioCtx.resume()
    } catch {
      analyser = null
    }
    const buf = new Float32Array(512)
    const spoken = text.replace(/[^a-z\s]/gi, '').replace(/\s+/g, ' ').trim() || ' '
    const words = wordStarts(text)
    let w = -1
    let raf = 0
    const tick = () => {
      if (analyser) {
        analyser.getFloatTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
        lipLevel.rms = Math.sqrt(sum / buf.length)
        // the shape comes from the letter being spoken now (its place in the line), the opening from the
        // loudness: silence closes the mouth, a loud vowel opens it fully
        const gate = Math.min(1, Math.max(0, (lipLevel.rms - 0.008) * 12))
        const f = a.duration && Number.isFinite(a.duration) ? a.currentTime / a.duration : 0
        const [o, r] = shapeOf(spoken[Math.min(spoken.length - 1, Math.floor(f * spoken.length))] ?? ' ')
        const open = gate < 0.12 ? 0 : Math.max(0.12, o) * (0.55 + 0.45 * gate)
        mouth.open += (open - mouth.open) * 0.55
        mouth.round += (r - mouth.round) * 0.45
      }
      if (a.duration && Number.isFinite(a.duration)) {
        const f = a.currentTime / a.duration
        while (w + 1 < words.length && words[w + 1].at <= f) {
          w++
          onWord?.(words[w].ci)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    const done = (ok: boolean) => {
      cancelAnimationFrame(raf)
      URL.revokeObjectURL(url)
      if (playing === a) playing = null
      mouth.active = false
      mouth.open = 0
      resolve(ok)
    }
    a.onended = () => done(true)
    a.onerror = () => done(false)
    a.onpause = () => {
      if (!a.ended) done(true)
    }
    if (!stillCurrent()) return done(true)
    mouth.active = true
    a.play()
      .then(() => {
        onWord?.(0)
        raf = requestAnimationFrame(tick)
      })
      .catch(() => done(false))
  })
}

export function speak(text: string, muted: boolean, stillCurrent: () => boolean, onWord?: (charIndex: number) => void): Promise<void> {
  // only the natural voice (Piper); without it the line plays as captions, silently, at reading pace
  if (!muted && text.trim() && neural !== 'no') {
    return fetchClip(text).then(async (blob) => {
      if (!stillCurrent()) return
      if (blob && (await playClip(blob, text, stillCurrent, onWord))) return
      return speakBrowser(text, true, stillCurrent, onWord)
    })
  }
  return speakBrowser(text, true, stillCurrent, onWord)
}

function speakBrowser(text: string, muted: boolean, stillCurrent: () => boolean, onWord?: (charIndex: number) => void): Promise<void> {
  return new Promise((resolve) => {
    const reading = readingMs(text)
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
    if (!text.trim()) return resolve()
    const finish = () => {
      stopMouth()
      resolve()
    }
    if (muted || !synth || !stillCurrent()) {
      // no voice: the lips still move with the caption, at reading speed
      mouth.active = true
      sayLine(text, reading * 0.92)
      paceWords(text, reading * 0.92, onWord)
      setTimeout(finish, reading)
      return
    }
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 1.03
    const voice = pickVoice(synth)
    if (voice) u.voice = voice
    let gotBoundary = false
    u.onstart = () => {
      mouth.active = true
      // some voices never report word timings: fall back to pacing the line if none arrive
      setTimeout(() => {
        if (!gotBoundary && mouth.active) {
          sayLine(text, reading)
          paceWords(text, reading, onWord && ((ci) => ci > 0 && onWord(ci)))
        }
      }, 500)
    }
    u.onboundary = (e) => {
      if (e.name && e.name !== 'word') return
      gotBoundary = true
      onWord?.(e.charIndex)
      const len = e.charLength || (text.slice(e.charIndex).search(/\s/) + 1 || text.length - e.charIndex)
      sayWord(text.substr(e.charIndex, len))
    }
    const done = setTimeout(finish, reading * 2 + 2000)
    u.onend = () => {
      clearTimeout(done)
      finish()
    }
    u.onerror = () => {
      clearTimeout(done)
      setTimeout(finish, reading)
    }
    synth.cancel()
    synth.speak(u)
  })
}

export function hush() {
  if (playing) {
    playing.pause()
    playing = null
  }
  if (typeof window !== 'undefined') window.speechSynthesis?.cancel()
  stopMouth()
}
