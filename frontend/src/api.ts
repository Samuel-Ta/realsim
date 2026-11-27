// Thin typed wrappers around the backend. In dev, Vite proxies /api to :8000.
import type {
  AnswerResult,
  BallSuggestion,
  BuddyAnswer,
  CompareRequest,
  CompareResponse,
  Health,
  Investigation,
  InvestigationResult,
  MeasureRequest,
  MeasureResponse,
  MysteryCase,
  MysteryReveal,
  ParsedProblem,
  QA,
  SimulateRequest,
  SimulateResponse,
  VideoInfo,
} from './types'
import type { FamilyInfo, ProblemResponse, SolveResponse } from './scene/SceneGraph'
import type { CurriculumResponse, FormulaSolution, PracticeQuestion, PracticeResult, QuantityInfo, SectionDetail } from './platform/types'
import type { EngineInfo, Figure } from './platform/figure'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    // FormData bodies (file uploads) must let the browser set their own Content-Type.
    const json = !(init?.body instanceof FormData)
    res = await fetch(path, {
      ...init,
      headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, 'Cannot reach the RealSim backend. Is it running on port 8000?')
  }
  if (!res.ok) {
    throw new ApiError(res.status, await errorMessage(res))
  }
  return res.json() as Promise<T>
}

// FastAPI errors carry `detail`: a string, or a list of validation errors for 422.
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) {
      return body.detail.map((d: { loc?: string[]; msg: string }) => `${d.loc?.at(-1) ?? ''}: ${d.msg}`).join('; ')
    }
  } catch {
    // fall through
  }
  return `Request failed (HTTP ${res.status})`
}

export const getHealth = () => request<Health>('/api/health')

export const parseProblem = (text: string) =>
  request<ParsedProblem>('/api/parse', { method: 'POST', body: JSON.stringify({ text }) })

export const simulate = (req: SimulateRequest, signal?: AbortSignal) =>
  request<SimulateResponse>('/api/simulate', { method: 'POST', body: JSON.stringify(req), signal })

export function uploadVideo(file: File) {
  const body = new FormData()
  body.append('file', file)
  return request<VideoInfo>('/api/videos', { method: 'POST', body })
}

export const sampleVideo = () => request<VideoInfo>('/api/videos/sample', { method: 'POST' })

export const frameUrl = (videoId: string, index: number) => `/api/videos/${videoId}/frames/${index}.jpg`

export const measureVideo = (videoId: string, req: MeasureRequest) =>
  request<MeasureResponse>(`/api/videos/${videoId}/measure`, { method: 'POST', body: JSON.stringify(req) })

export const compare = (req: CompareRequest, signal?: AbortSignal) =>
  request<CompareResponse>('/api/compare', { method: 'POST', body: JSON.stringify(req), signal })

export const investigate = (req: CompareRequest) =>
  request<InvestigationResult>('/api/investigate', { method: 'POST', body: JSON.stringify(req) })

export const askFollowUp = (compare: CompareRequest, investigation: Investigation | null, history: QA[], question: string) =>
  request<AnswerResult>('/api/investigate/ask', {
    method: 'POST',
    body: JSON.stringify({ compare, investigation, history, question }),
  })

export const startMystery = () => request<MysteryCase>('/api/mystery', { method: 'POST' })

export const revealMystery = (videoId: string, guess: string) =>
  request<MysteryReveal>(`/api/mystery/${videoId}/reveal`, { method: 'POST', body: JSON.stringify({ guess }) })

export const buddyTour = (compare: CompareRequest) =>
  request<BuddyAnswer>('/api/buddy/tour', { method: 'POST', body: JSON.stringify({ compare }) })

export const buddyAsk = (compare: CompareRequest, question: string, history: QA[]) =>
  request<BuddyAnswer>('/api/buddy/ask', { method: 'POST', body: JSON.stringify({ compare, question, history }) })

export const prepareFrames = (videoId: string, first: number, last: number, stride: number) =>
  request<{ frames: number }>(`/api/videos/${videoId}/frames/prepare?first=${first}&last=${last}&stride=${stride}`, { method: 'POST' })

export const suggestBall = (videoId: string) => request<BallSuggestion | null>(`/api/videos/${videoId}/suggest-ball`)

// --- RealSim 2: the physics engine's families ---

export const getFamilies = () => request<FamilyInfo[]>('/api/families')

export const solveFamily = (
  family: string,
  params: Record<string, number | string>,
  version: number,
  previous: Record<string, number | string> | null,
  signal?: AbortSignal,
) => request<SolveResponse>('/api/solve', { method: 'POST', body: JSON.stringify({ family, params, version, previous }), signal })

export const readProblem = (text: string) => request<ProblemResponse>('/api/problem', { method: 'POST', body: JSON.stringify({ text }) })

export interface LessonAnswer {
  lesson: Record<string, unknown>[]
  guards: string[]
  source: 'ai' | 'code_ai_unavailable'
}

export const askLesson = (family: string, params: Record<string, number | string>, question: string, history: QA[]) =>
  request<LessonAnswer>('/api/lesson/ask', { method: 'POST', body: JSON.stringify({ family, params, question, history }) })

// --- the physics platform: curriculum, capabilities and the formula engine

export const getCurriculum = () => request<CurriculumResponse>('/api/curriculum')

export const getSection = (id: string) => request<SectionDetail>(`/api/curriculum/section/${encodeURIComponent(id)}`)

export const getTopicQuantities = (topic: string) => request<QuantityInfo[]>(`/api/topics/${encodeURIComponent(topic)}/quantities`)

export const solveFormulas = (topic: string, givens: { quantity: string; value: number; unit: string }[], target: string, text?: string) =>
  request<FormulaSolution>('/api/formulas/solve', { method: 'POST', body: JSON.stringify({ topic, givens, target, text }) })

export const getEngines = () => request<EngineInfo[]>('/api/engines')

export interface TextbookFigure {
  id: string
  book: string
  grade: number
  unit: string
  figure: string
  title: string
  lab: string // "engine:<name>" or a 3D family
  params: Record<string, number | string>
  section: string
}
export const getEthiopianFigures = () => request<{ books: Record<string, string>; credit: string; figures: TextbookFigure[] }>('/api/textbook/ethiopia')

export const runEngine = (name: string, params: Record<string, number | string>, signal?: AbortSignal) =>
  request<Figure>(`/api/engines/${encodeURIComponent(name)}/run`, { method: 'POST', body: JSON.stringify(params), signal })

export const generatePractice = (topic: string, count: number, seed?: number) =>
  request<{ topic: string; questions: PracticeQuestion[] }>('/api/practice/generate', { method: 'POST', body: JSON.stringify({ topic, count, seed }) })

export const checkPractice = (answer: { formula: string; target: string; givens: { symbol: string; value: number; unit: string }[]; value: number; unit: string; reveal: boolean; answer_unit: string }) =>
  request<PracticeResult>('/api/practice/check', { method: 'POST', body: JSON.stringify(answer) })

/** A "why" question answered with one of the explainer films, cut and re-narrated for it (checked by the backend). */
export interface TobyPlan {
  film: string
  title: string
  intro: string
  lines: { shot: number; say: string }[]
  outro: string
  source: 'ai' | 'keywords'
  notes: string[]
}
export const askToby = (question: string, films: { id: string; title: string; lines: string[] }[], signal?: AbortSignal) =>
  request<TobyPlan>('/api/explain', { method: 'POST', body: JSON.stringify({ question, films }), signal })

/** A question no film covers: Dr. Toby's answer in a few plain sentences (no numbers; checked by the backend). */
export interface WordAnswer {
  title: string
  answer: string
  film: string | null // the closest film, whose lab the student can try
  on_topic: boolean
  source: 'ai' | 'none'
}
/** A film built for one question by the film builder (template "same experiment, different worlds"). Every number in
 *  its lines and readouts comes from the worlds engine; the frontend only chooses the camera for each shot. */
export interface BuiltFilm {
  template: 'worlds' | 'whatif'
  /** the engine whose lab the film shows ('worlds' for the worlds template) */
  engine: string
  title: string
  params: Record<string, number | string>
  shots: { say: string; kind: 'wide' | 'world' | 'globe' | 'globes' | 'run' | 'variant' | 'close'; world: number | null; variant: number | null; toby: boolean }[]
  answer: string
  readouts: { id: string; label: string; value: number | null; unit: string; source: 'input' | 'result' }[]
  /** "whatif": each setup the film shows, with the engine's numbers */
  variants: { params: Record<string, number | string>; readouts: { id: string; label: string; value: number | null; unit: string; source: 'input' | 'result' }[] }[]
  checks_passed: number
  checks_total: number
  source: 'keywords' | 'ai'
  notes: string[]
}
export const buildFilm = (question: string, signal?: AbortSignal) => request<BuiltFilm>('/api/build', { method: 'POST', body: JSON.stringify({ question }), signal })
/** A film made for any question by the director (backend director.py): props and shots from RealSim's 3D kit, planned by
 *  the AI from a Wikipedia article and checked by code. Its lines have no numbers. */
export interface DirectedFilm {
  title: string
  props: { id: string; name: string; look: string; color: string; size: 'small' | 'medium' | 'large'; model_url: string | null; credit: string | null }[]
  shots: { say: string; visual: { kind: 'show' | 'cutaway' | 'flow' | 'wave' | 'beam' | 'zoom' | 'pulse' | 'spin'; target: string; to: string | null; parts: string[]; color: string | null; label: string | null } }[]
  answer: string
  lab: string | null
  source: { title: string; url: string } | null
  ai: 'gemini' | 'ollama' | 'anthropic'
  notes: string[]
}
export const directFilm = (question: string, signal?: AbortSignal) => request<DirectedFilm>('/api/direct', { method: 'POST', body: JSON.stringify({ question }), signal })
export const answerInWords = (question: string, films: { id: string; title: string; lines: string[] }[], signal?: AbortSignal) =>
  request<WordAnswer>('/api/answer', { method: 'POST', body: JSON.stringify({ question, films }), signal })
