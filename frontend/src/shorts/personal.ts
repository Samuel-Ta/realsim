// An explainer cut for one question: the film's opening shot carries the question, the chosen scenes carry the new
// lines, and the closing shot carries the answer. Scenes left out still hand their changes on (a lens that was cut
// open stays open), so every picture is where the story left it.
import type { TobyPlan } from '../api'
import type { CutState } from './cutaway'
import { SHORTS } from './index'
import type { Shot, ShortDef } from './types'

/** What the backend needs to choose and word a film: each one's id, title and lines, in order. */
export const films = () => SHORTS.map((s) => ({ id: s.id, title: s.title, lines: s.shots.map((x) => x.say) }))

export function personalise(base: ShortDef, plan: TobyPlan): ShortDef {
  const n = base.shots.length
  const carry = (from: number, to: number): CutState => {
    const c: CutState = {}
    for (let i = from; i < to; i++) Object.assign(c, base.shots[i].set ?? {}, base.shots[i].cue?.set ?? {})
    return c
  }
  const shots: Shot[] = [{ ...base.shots[0], say: plan.intro }]
  let prev = 0
  for (const l of plan.lines) {
    if (l.shot <= prev || l.shot >= n - 1) continue
    const s = base.shots[l.shot]
    shots.push({ ...s, say: l.say, set: { ...carry(prev + 1, l.shot), ...(s.set ?? {}) } })
    prev = l.shot
  }
  const last = base.shots[n - 1]
  shots.push({ ...last, say: plan.outro, set: { ...carry(prev + 1, n - 1), ...(last.set ?? {}) } })
  return { ...base, title: plan.title, shots }
}
