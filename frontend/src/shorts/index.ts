// The Shorts, in feed order. Each one ends by opening its live lab.
import { atwoodShort } from './atwoodShort'
import { ballisticShort } from './ballisticShort'
import { circuitShort } from './circuitShort'
import { fallingShort } from './fallingShort'
import { fieldsShort } from './fieldsShort'
import { gasShort } from './gasShort'
import { inclineShort } from './inclineShort'
import { opticsShort } from './opticsShort'
import { orbitsShort } from './orbitsShort'
import { pendulumShort } from './pendulumShort'
import { projectileShort } from './projectileShort'
import { wavesShort } from './wavesShort'
import type { ShortDef } from './types'

export const SHORTS: ShortDef[] = [circuitShort, pendulumShort, opticsShort, gasShort, wavesShort, fieldsShort, orbitsShort, projectileShort, fallingShort, atwoodShort, ballisticShort, inclineShort]
