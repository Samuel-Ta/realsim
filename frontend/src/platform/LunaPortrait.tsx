// Dr. Toby on his own (the file keeps the tutor's old name): the 2D presenter for the homepage and anywhere
// the tutor is introduced. Presentation only.

import { Toby2D } from '../toby/Toby2D'

export function LunaPortrait({ speaking = false, className }: { speaking?: boolean; pointing?: boolean; paused?: boolean; className?: string }) {
  return (
    <div className={`luna-portrait ${className ?? ''}`}>
      <Toby2D chatter={speaking} />
    </div>
  )
}
