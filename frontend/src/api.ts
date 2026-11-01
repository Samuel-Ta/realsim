// Thin typed wrappers around the backend. In dev, Vite proxies /api to :8000.
import type { Health, ParsedProblem, SimulateRequest, SimulateResponse } from './types'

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
    res = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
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
