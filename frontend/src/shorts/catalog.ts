// What the rest of the site needs to know about the Shorts, without loading their 3D scenes.
export interface ShortInfo {
  id: string
  title: string
  /** the why or how question the film answers, in a student's words */
  question: string
  /** the answer in brief, as the film shows it (plain words, no numbers: those come from the engine) */
  answer: string
  /** the lab it leads into: 'engine:<name>' or a 3D lab such as 'incline' */
  lab: string
}

export const SHORT_LIST: ShortInfo[] = [
  { id: 'pendulum', title: 'Why a pendulum keeps perfect time', question: 'Why does a pendulum keep perfect time?', answer: 'The weight doesn’t matter: gravity pulls harder on a heavy ball, but it is also harder to move, and the two cancel out. Only the length sets the beat, so a longer pendulum swings more slowly.', lab: 'engine:pendulum' },
  { id: 'feather', title: 'The coin and the feather', question: 'Why does a feather fall as fast as a coin without air?', answer: 'Air holds the light, wide feather back. Take the air away and everything falls the same way, speeding up at exactly the same rate.', lab: 'falling' },
  { id: 'orbit', title: "Why satellites don't fall down", question: 'Why don’t satellites fall down?', answer: 'A satellite is falling all the time. It moves sideways so fast that the round Earth curves away beneath it as quickly as it falls, so it keeps missing the ground.', lab: 'engine:orbits' },
  { id: 'lens', title: 'Why a lens turns the world upside down', question: 'Why does a lens turn the world upside down?', answer: 'Glass slows light down, so every ray bends towards the thicker middle of the lens. Rays from the top of an object cross over and land at the bottom, so the picture comes out upside down.', lab: 'engine:optics' },
  { id: 'bulb', title: 'How a bulb lights up instantly', question: 'How does a bulb light up the moment you flip the switch?', answer: 'The wire is already full of electrons. Close the switch and the battery’s push races round the loop almost at the speed of light, so they all start moving at once and the thin coil glows.', lab: 'engine:circuits' },
  { id: 'ramp', title: 'Why a block suddenly slides', question: 'Why does a block on a slope suddenly start to slide?', answer: 'Friction is the tiny bumps of two surfaces catching on each other. Tilt the ramp and more of gravity’s pull runs downhill while less presses the block in, until the grip gives way.', lab: 'incline' },
  { id: 'projectile', title: 'Dropped or fired: which lands first?', question: 'Why do a dropped ball and a fired ball land together?', answer: 'Gravity pulls both balls down in exactly the same way. The sideways speed only carries the fired ball along; it doesn’t change how fast it falls, so they land together.', lab: 'engine:projectile' },
  { id: 'gas', title: 'Why a balloon shrinks in the freezer', question: 'Why does a balloon shrink in the freezer?', answer: 'A gas pushes because its molecules keep hitting the walls. In the cold they slow down and hit more gently, so the air inside takes up less room and the balloon shrinks.', lab: 'engine:gas' },
  { id: 'string', title: 'How a string plays a note', question: 'How does a string play a note?', answer: 'Waves run along the string and bounce back from the ends. Only patterns with whole loops fit, so it rings at clear notes, and pulling it tighter makes every note higher.', lab: 'engine:waves' },
  { id: 'field', title: 'What fills the space between charges', question: 'How do charges push and pull without touching?', answer: 'Charges fill the space around them with an electric field, and the field does the pushing. Opposite charges pull together; like charges push apart.', lab: 'engine:fields' },
  { id: 'pulley', title: 'Two weights, one pulley', question: 'Why does the heavier weight fall so slowly on a pulley?', answer: 'Gravity pulls on both weights, a little harder on the heavy one. Only that difference drives the motion, and it has to move both weights, so it speeds up gently.', lab: 'engine:atwood' },
  { id: 'ballistic', title: 'Timing a ball with a block of wood', question: 'How can a block of wood measure a ball’s speed?', answer: 'When the ball sticks in the block it shares its momentum, so they move off together much more slowly. The swing turns that speed into height, and the height lets you work back to the ball’s speed.', lab: 'engine:ballistic' },
]

export const shortForLab = (lab: string) => SHORT_LIST.find((s) => s.lab === lab)
export const shortForEngine = (engine: string) => shortForLab(`engine:${engine}`)
export const shortById = (id: string) => SHORT_LIST.find((s) => s.id === id)
