// Shared post-processing pieces for every 3D stage: ambient occlusion first (it reads depth), anti-aliasing
// last. Presentation only.

import { N8AO, SMAA } from '@react-three/postprocessing'
import type { ReactElement } from 'react'
import type { QualitySettings } from './visualConfig'

/** Contact darkening where parts meet (under a block, round a post's foot). Its radius follows the scene's size. */
export function occlusion(q: QualitySettings, size: number): ReactElement[] {
  if (q.ao === 'off') return []
  return [
    <N8AO
      key="ao"
      aoRadius={size * 0.07}
      distanceFalloff={0.6}
      intensity={q.ao === 'full' ? 2.4 : 2}
      quality={q.ao === 'full' ? 'medium' : 'performance'}
      halfRes={q.ao === 'half'}
      color="black"
    />,
  ]
}

/** Edge smoothing for tiers without hardware multisampling (runs after tone mapping). */
export function antialias(q: QualitySettings): ReactElement[] {
  return q.smaa ? [<SMAA key="smaa" />] : []
}
