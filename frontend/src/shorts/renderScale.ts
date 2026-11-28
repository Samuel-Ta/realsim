// While the demo video records (?demo=record), the 3D is drawn at a lower resolution and stretched to fit: a laptop's
// graphics chip can then keep up with drawing the scene and recording it at once.
const recording = typeof location !== 'undefined' && new URLSearchParams(location.search).get('demo') === 'record'
export const RECORD_DPR = 0.6
/** true while the demo video records: the heaviest effects are left out so the picture stays smooth */
export const RECORDING = recording
/** ?lite=shadows,effects,env: switch parts of the film's rendering off, to see what a slow computer struggles with */
export const LITE = new Set((typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lite') ?? '' : '').split(','))
export const DPR: number | [number, number] = recording || location.search.includes('lowres') ? RECORD_DPR : [1, 1.75]
export function capDpr<T>(dpr: T): T | number {
  return recording ? RECORD_DPR : dpr
}
