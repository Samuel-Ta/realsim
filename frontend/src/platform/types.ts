// The physics platform: curriculum, capabilities and formula-engine answers. Mirrors backend/api.py.

export type Status = 'planned' | 'in development' | 'implemented' | 'tested' | 'validated' | 'fully integrated'
export type Capability = 'curriculum' | 'concepts' | 'equations' | 'recognition' | 'solver' | 'validation' | 'visualization' | 'worked_solutions' | 'practice'

export type Counts = Record<Status, number> & { total: number; solvable: number }

export interface SectionSummary {
  id: string
  title: string
  level: 'school' | 'undergraduate' | 'advanced'
  concepts: string[]
  sim_idea: string
  status: Status
  capabilities: Record<Capability, Status>
  formulas: number
  examples: number
  families: string[]
}

export interface ChapterSummary {
  id: string
  title: string
  sections: SectionSummary[]
  counts: Counts
}

export interface BranchSummary {
  id: string
  title: string
  group: string
  description: string
  chapters: ChapterSummary[]
  counts: Counts
}

export interface CurriculumResponse {
  statuses: Status[]
  capabilities: Capability[]
  summary: {
    branches: number
    chapters: number
    sections: number
    formulas: number
    formulas_verified: number
    counts: Counts
    by_capability: Record<Capability, Record<Status, number>>
  }
  branches: BranchSummary[]
}

export interface FormulaInfo {
  id: string
  title: string
  tex: string
  kind: string
  assumptions: string[]
  validity: string[]
  note: string
  variables: { symbol: string; quantity: string; name: string; tex: string; unit: string }[]
  constants: { symbol: string; name: string; tex: string; value: number; unit: string }[]
  examples: { given: Record<string, [number, string]>; find: string; expect: [number, string]; source: string }[]
  verified: boolean
  dimensions: string
}

export interface SectionDetail {
  id: string
  title: string
  level: string
  concepts: string[]
  sim_idea: string
  branch: { id: string; title: string }
  chapter: { id: string; title: string }
  status: Status
  capabilities: Record<Capability, Status>
  families: string[]
  formulas: FormulaInfo[]
  explanation: { idea: string; watch: string; example: string } | null
}

export interface QuantityInfo {
  id: string
  name: string
  tex: string
  unit: string
  dim: string
}

export interface SolveStep {
  formula: string
  title: string
  kind: string
  finds: string
  equation_tex: string
  rearranged_tex: string
  substituted_tex: string
  value: number
  unit: string
  method: 'exact' | 'numerical'
  alternatives: number[]
}

export interface FormulaSolution {
  ok: boolean
  target: string
  target_name: string
  target_tex: string
  value: number | null
  value_text: string | null
  unit: string
  message: string
  steps: SolveStep[]
  givens: { quantity: string; name: string; tex: string; value: number; unit: string; si: number; si_unit: string }[]
  constants: { symbol: string; tex: string; name: string; value: number; unit: string; note: string }[]
  assumptions: string[]
  validity: string[]
  checks: { name: string; ok: boolean; value: number; tolerance: number; detail?: string }[]
  unused: string[]
}

export interface FormulaAnswer {
  supported: true
  kind: 'formula'
  reason: string
  topic: { chapter: string; chapter_title: string; branch: string; branch_title: string; sections: string[] }
  reading: string[]
  analysis: { subject: string; topic: string; question_type: 'conceptual' | 'numerical'; belief: string; reason: string; assumptions: string[] }
  plan: { strategy: string; stages: { id: string; title: string; detail: string }[] }
  solution: FormulaSolution
  quantities: QuantityInfo[]
}

export interface PracticeQuestion {
  formula: string
  section: string
  title: string
  target: string
  target_name: string
  target_tex: string
  answer_unit: string
  givens: { symbol: string; quantity: string; name: string; tex: string; value: number; unit: string }[]
  prompt: string
  notes: string[]
  constants: { symbol: string; tex: string; name: string; value: number; unit: string }[]
  hint_tex: string
}

export interface PracticeResult {
  correct: boolean
  verdict: string
  message: string
  hint: string
  solution?: FormulaSolution
  answer?: { value: number; unit: string } // in the unit the question asked for
}
