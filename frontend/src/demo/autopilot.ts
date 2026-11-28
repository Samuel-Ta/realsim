// The demo video, recorded by the app itself: it drives the real app through docs/demo-script.md, with Dr. Toby narrating.
// http://localhost:5173/?demo is a rehearsal (it also saves every film and voice, so the recording plays them at once);
// ?demo=record records this tab with its sound and downloads realsim-demo.webm. record-demo.bat opens it in its own window.
// Nothing here is faked: every film, lab and answer on screen comes from the running app.

import { hush, prepareFilmVoice, speak } from '../teaching/speech'

const LINES = {
  intro: 'Students ask why all the time. A textbook answers with an equation, and many schools have no lab. RealSim answers with an experiment.',
  ask: 'Ask a question in your own words.',
  built: 'No film for that question existed, so RealSim built one, and worked out every number with its physics engine.',
  lab: 'Then try it yourself. The same scene is now a live lab. Change the experiment or the world, and the engine works it all out again.',
  scratch: 'For any other question, RealSim makes a film from scratch.',
  directed: 'RealSim looks the topic up, plans the shots, and builds the film in 3D.',
  whatif: 'Ask what happens if you change something, and RealSim runs the experiment both ways.',
  homework: 'Homework works too. RealSim reads the numbers, checks each one against the question, and solves it in 3D.',
  outro: 'RealSim. Ask why, and see it happen. Built by Samuel for the STEM2Connect AI Hackathon, with Claude as a coding assistant.',
}
const QUESTIONS = {
  moon: 'How high could I jump on the Moon?',
  microwave: 'How does a microwave heat food?',
  whatif: 'What happens to the image if the candle moves closer to the lens?',
  homework: 'A 2 kg block rests on a 35° ramp. The coefficients of friction are μs = 0.5 and μk = 0.4. Does it slide, and what is its acceleration?',
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// 720p: a laptop can draw the 3D and record it smoothly at this size; at 1080p it managed about 13 frames a second
const SIZE = [1280, 720] as const

// a log of the run (requests, sound, visibility), downloaded beside the video so a bad take can be explained
const t0 = performance.now()
const notes: string[] = []
const note = (m: string) => notes.push(`${((performance.now() - t0) / 1000).toFixed(1)}s ${m}`)
function watchRun() {
  const realFetch = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const t = performance.now()
    try {
      const r = await realFetch(input, init)
      if (url.includes('/api/')) note(`${url.split('/api/')[1].slice(0, 50)} ${r.status} ${Math.round(performance.now() - t)}ms`)
      return r
    } catch (e) {
      note(`${url.split('/api/')[1]?.slice(0, 50) ?? url} FAILED ${(e as Error).name} ${Math.round(performance.now() - t)}ms`)
      throw e
    }
  }
  const realPlay = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    const el = this
    const started = performance.now()
    const p = realPlay.call(el)
    p.catch((e: Error) => note(`play() refused: ${e.name} ${e.message}`))
    // a clip that stops early (paused or stalled by the browser) shows up here
    el.addEventListener('pause', () => !el.ended && el.currentTime > 0 && note(`clip paused at ${el.currentTime.toFixed(1)} of ${el.duration.toFixed(1)}s`), { once: true })
    el.addEventListener('stalled', () => note('clip stalled'), { once: true })
    el.addEventListener('ended', () => {
      const took = (performance.now() - started) / 1000
      if (took > el.duration + 1.5) note(`clip of ${el.duration.toFixed(1)}s took ${took.toFixed(1)}s`)
    }, { once: true })
    return p
  }
  document.addEventListener('visibilitychange', () => note(`page ${document.visibilityState}`))
  // frames drawn per second, every five seconds
  let frames = 0
  const count = () => {
    frames++
    requestAnimationFrame(count)
  }
  requestAnimationFrame(count)
  setInterval(() => {
    note(`fps ${(frames / 5).toFixed(0)}`)
    frames = 0
  }, 5000)
  const warn = console.warn.bind(console)
  console.warn = (...args: unknown[]) => {
    note(`warning: ${args.map(String).join(' ').slice(0, 200)}`)
    warn(...args)
  }
}

async function waitFor<T>(find: () => T | null | undefined | false, what: string, timeout = 120000): Promise<T> {
  const t0 = performance.now()
  for (;;) {
    const found = find()
    if (found) return found
    if (performance.now() - t0 > timeout) throw new Error(`Waited too long for ${what}.`)
    await sleep(200)
  }
}

const $ = <E extends HTMLElement>(sel: string) => document.querySelector<E>(sel)
function byText(sel: string, text: string): HTMLElement | null {
  return Array.from(document.querySelectorAll<HTMLElement>(sel)).find((e) => e.offsetParent !== null && e.innerText.toLowerCase().includes(text.toLowerCase())) ?? null
}

// ---------- what the viewer sees besides the app: a pointer, the narration's captions, and the closing card ----------
const layer = document.createElement('div')
layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;font-family:"Inter Variable",Inter,system-ui,sans-serif'
const pointer = document.createElement('div')
pointer.style.cssText =
  'position:absolute;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(255,255,255,.9);border:2px solid #1d1a17;box-shadow:0 2px 10px rgba(0,0,0,.35);transform:translate(960px,700px);transition:transform .7s cubic-bezier(.3,.7,.2,1),scale .15s;opacity:0'
const caption = document.createElement('div')
caption.style.cssText =
  'position:absolute;left:50%;bottom:44px;transform:translateX(-50%);max-width:min(1100px,86vw);padding:14px 26px;border-radius:14px;background:rgba(24,20,17,.82);color:#fbf6ee;font-size:clamp(17px,1.5vw,27px);line-height:1.35;text-align:center;opacity:0;transition:opacity .3s'
layer.append(pointer, caption)

let at = { x: 960, y: 700 }
async function pointTo(el: HTMLElement) {
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  await sleep(600)
  const r = el.getBoundingClientRect()
  at = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  pointer.style.opacity = '1'
  pointer.style.transform = `translate(${at.x}px,${at.y}px)`
  await sleep(750)
}
async function click(el: HTMLElement) {
  await pointTo(el)
  pointer.style.scale = '0.75'
  await sleep(140)
  pointer.style.scale = '1'
  el.click()
  await sleep(400)
}
async function typeInto(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  await click(input)
  input.focus()
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!
  for (let i = 1; i <= text.length; i++) {
    set.call(input, text.slice(0, i))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await sleep(38 + Math.random() * 45)
  }
  await sleep(500)
}
async function ask(text: string) {
  window.scrollTo({ top: 0, behavior: 'smooth' })
  await sleep(700)
  const box = await waitFor(() => $<HTMLTextAreaElement>('#toby-why'), 'the question box')
  await typeInto(box, text)
  box.form?.requestSubmit()
  pointer.style.opacity = '0'
}

// Dr. Toby narrates in his Gemini voice (saved after the first run), with the words on screen
async function narrate(key: keyof typeof LINES) {
  const ctrl = new AbortController()
  note(`narrate ${key}: voice ${await prepareFilmVoice(Object.values(LINES), true, ctrl.signal, 60000)}`)
  caption.textContent = LINES[key]
  caption.style.opacity = '1'
  await speak(LINES[key], false, () => true)
  caption.style.opacity = '0'
  await sleep(350)
}

async function watchFilm(maxMs = 150000) {
  await waitFor(() => $('.short-end'), 'the film to end', maxMs)
  await sleep(1800)
}
async function closeFilm() {
  const x = await waitFor(() => $<HTMLElement>('.short-side [aria-label="Close"]'), 'the film’s close button')
  await click(x)
  pointer.style.opacity = '0'
  await sleep(900)
}

function endCard() {
  const card = document.createElement('div')
  card.style.cssText =
    'position:absolute;inset:0;display:grid;place-content:center;gap:18px;text-align:center;background:#f3efe7;color:#1d1a17;opacity:0;transition:opacity .8s'
  card.innerHTML =
    '<b style="font-size:76px;font-weight:650;letter-spacing:-.02em">RealSim</b><span style="font-size:30px">Ask why. See it happen.</span><span style="font-size:20px;opacity:.65">github.com/Samuel-Ta/realsim</span>'
  layer.insertBefore(card, caption)
  requestAnimationFrame(() => (card.style.opacity = '1'))
}

// ---------- recording this tab, with its sound ----------
async function startRecording(): Promise<() => Promise<void>> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 30, width: { ideal: SIZE[0] }, height: { ideal: SIZE[1] } },
    audio: true,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
  } as DisplayMediaStreamOptions)
  // H.264 is encoded by the graphics chip; VP9 in software stole so much time from the 3D that the picture stuttered
  const type = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
  note(`recording as ${type}`)
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  rec.start(1000)
  return async () => {
    const stopped = new Promise((r) => (rec.onstop = r))
    rec.stop()
    await stopped
    stream.getTracks().forEach((t) => t.stop())
    for (const [name, blob] of [
      [type?.startsWith('video/mp4') ? 'realsim-demo.mp4' : 'realsim-demo.webm', new Blob(chunks, { type: type?.split(';')[0] ?? 'video/webm' })],
      ['realsim-demo-log.txt', new Blob([notes.join('\n')], { type: 'text/plain' })],
    ] as const) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name
      document.body.append(a)
      a.click()
      await sleep(800)
    }
  }
}

export async function runDemo(record: boolean) {
  // a recording window that reloads (the code changed) doesn't start a second recording by itself
  if (record && sessionStorage.getItem('realsim-demo-recorded')) return
  if (record) sessionStorage.setItem('realsim-demo-recorded', '1')
  watchRun()
  document.body.append(layer)
  if (record) {
    // blurs behind panels and shadows under the animated drawings are redrawn every frame: costly on a laptop's
    // graphics chip while it also records, and hardly visible in a video
    const calm = document.createElement('style')
    calm.textContent = '*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}svg,.toby-corner,.short-toby{filter:none!important}'
    document.head.append(calm)
  }
  // the window is sized for a 1280 × 720 picture; an app window can be nudged to it exactly
  if (record && (innerWidth !== SIZE[0] || innerHeight !== SIZE[1])) {
    try {
      window.resizeBy(SIZE[0] - innerWidth, SIZE[1] - innerHeight)
    } catch {
      /* the video is cropped afterwards instead */
    }
  }
  const log = (m: string) => console.info(`[demo] ${m}`)
  await waitFor(() => $('#toby-why'), 'the home page')
  await sleep(2500)
  const stop = record ? await startRecording() : null
  log(`recording ${innerWidth}×${innerHeight}`)
  try {
    await sleep(1200)
    await narrate('intro')
    await narrate('ask')
    await ask(QUESTIONS.moon)
    await watchFilm()
    await narrate('built')
    await click(await waitFor(() => $<HTMLElement>('.short-end .short-try'), 'Open the lab'))
    await waitFor(() => $('.elab'), 'the lab')
    await sleep(2500)
    const talking = narrate('lab')
    await sleep(1500)
    const weigh = byText('.elab-choice button', 'weigh')
    if (weigh) await click(weigh)
    await sleep(1500)
    const worlds = Array.from(document.querySelectorAll<HTMLSelectElement>(".elab-select select"))
    const last = worlds[worlds.length - 1]
    const saturn = last && Array.from(last.options).find((o) => /saturn/i.test(o.text))
    if (last && saturn) {
      await pointTo(last)
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      set.call(last, saturn.value)
      last.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await talking
    await sleep(2500)
    await click(await waitFor(() => $<HTMLElement>('[aria-label="Close the lab"]'), 'the lab’s close button'))
    await sleep(1200)

    await narrate('scratch')
    await ask(QUESTIONS.microwave)
    await watchFilm(240000)
    await narrate('directed')
    await closeFilm()

    await narrate('whatif')
    await ask(QUESTIONS.whatif)
    await watchFilm()
    await closeFilm()

    const hw = await waitFor(() => $<HTMLInputElement>('input[aria-label="A homework problem"]'), 'the homework box')
    await typeInto(hw, QUESTIONS.homework)
    hw.form?.requestSubmit()
    pointer.style.opacity = '0'
    await sleep(1500)
    await waitFor(() => !byText('button', 'Reading…'), 'the problem to be read', 90000)
    note('problem read')
    await sleep(1500)
    await narrate('homework')
    await sleep(6000)

    endCard()
    await sleep(900)
    await narrate('outro')
    await sleep(2500)
  } catch (e) {
    log(`stopped: ${(e as Error).message} ${(e as Error).stack}`)
    note(`stopped: ${(e as Error).message}`)
    caption.textContent = `Demo stopped: ${(e as Error).message}`
    caption.style.opacity = '1'
  } finally {
    hush()
    if (stop) {
      await stop()
      // a recording window closes itself, so it doesn't keep drawing 3D in the background
      await sleep(4000)
      window.close()
    }
    log('done')
  }
}
