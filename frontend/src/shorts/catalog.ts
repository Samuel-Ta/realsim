// What the rest of the site needs to know about the Shorts, without loading their 3D scenes.
export interface ShortInfo {
  id: string
  title: string
  /** the lab it leads into: 'engine:<name>' or a 3D lab such as 'incline' */
  lab: string
}

export const SHORT_LIST: ShortInfo[] = [
  { id: 'bulb', title: 'How a bulb lights up instantly', lab: 'engine:circuits' },
  { id: 'pendulum', title: 'Why a pendulum keeps perfect time', lab: 'engine:pendulum' },
  { id: 'lens', title: 'Why a lens turns the world upside down', lab: 'engine:optics' },
  { id: 'gas', title: 'Why a balloon shrinks in the freezer', lab: 'engine:gas' },
  { id: 'string', title: 'How a string plays a note', lab: 'engine:waves' },
  { id: 'field', title: 'What fills the space between charges', lab: 'engine:fields' },
  { id: 'orbit', title: "Why satellites don't fall down", lab: 'engine:orbits' },
  { id: 'projectile', title: 'Dropped or fired: which lands first?', lab: 'engine:projectile' },
  { id: 'feather', title: 'The coin and the feather', lab: 'falling' },
  { id: 'pulley', title: 'Two weights, one pulley', lab: 'engine:atwood' },
  { id: 'ballistic', title: 'Timing a ball with a block of wood', lab: 'engine:ballistic' },
  { id: 'ramp', title: 'Why a block suddenly slides', lab: 'incline' },
]

export const shortForLab = (lab: string) => SHORT_LIST.find((s) => s.lab === lab)
export const shortForEngine = (engine: string) => shortForLab(`engine:${engine}`)
