// A small, consistent icon set (1.6 px strokes on a 24 px grid), drawn inline so it inherits colour.

import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 18, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      {children}
    </svg>
  )
}

export const Play = (p: P) => (
  <Svg {...p}>
    <path d="M7 5.5v13l11-6.5z" fill="currentColor" stroke="none" />
  </Svg>
)
export const Pause = (p: P) => (
  <Svg {...p}>
    <rect x="6.5" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" />
    <rect x="13.9" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" />
  </Svg>
)
export const Reset = (p: P) => (
  <Svg {...p}>
    <path d="M6 5v14M18 6l-8.5 6L18 18z" />
  </Svg>
)
export const StepBack = (p: P) => (
  <Svg {...p}>
    <path d="M15 6l-6 6 6 6" />
  </Svg>
)
export const StepForward = (p: P) => (
  <Svg {...p}>
    <path d="M9 6l6 6-6 6" />
  </Svg>
)
export const Reverse = (p: P) => (
  <Svg {...p}>
    <path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5" />
  </Svg>
)
export const Focus = (p: P) => (
  <Svg {...p}>
    <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
  </Svg>
)
export const Collapse = (p: P) => (
  <Svg {...p}>
    <path d="M6 12h12" />
  </Svg>
)
export const Expand = (p: P) => (
  <Svg {...p}>
    <path d="M12 6v12M6 12h12" />
  </Svg>
)
export const Close = (p: P) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)
export const Sound = (p: P) => (
  <Svg {...p}>
    <path d="M4 10v4h3.5L12 18V6L7.5 10z" />
    <path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" />
  </Svg>
)
export const Mute = (p: P) => (
  <Svg {...p}>
    <path d="M4 10v4h3.5L12 18V6L7.5 10z" />
    <path d="M16 9.5l5 5M21 9.5l-5 5" />
  </Svg>
)
export const Mic = (p: P) => (
  <Svg {...p}>
    <rect x="9" y="3.5" width="6" height="11" rx="3" />
    <path d="M6 11.5a6 6 0 0012 0M12 17.5V21" />
  </Svg>
)
export const Send = (p: P) => (
  <Svg {...p}>
    <path d="M4.5 12l15-7-5.5 14-2.5-5.5z" />
  </Svg>
)
export const Sliders = (p: P) => (
  <Svg {...p}>
    <path d="M5 7h9M18 7h1M5 17h3M12 17h7" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </Svg>
)
export const Spark = (p: P) => (
  <Svg {...p}>
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
  </Svg>
)
export const Chart = (p: P) => (
  <Svg {...p}>
    <path d="M4 19h16M6 16l4-5 3 3 5-7" />
  </Svg>
)
export const Video = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="6.5" width="12" height="11" rx="2" />
    <path d="M15.5 10.5l5-3v9l-5-3" />
  </Svg>
)
export const Settings = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2L18 18M6 18l1.8-1.8M16.2 7.8L18 6" />
  </Svg>
)
export const Stop = (p: P) => (
  <Svg {...p}>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />
  </Svg>
)
export const Camera = (p: P) => (
  <Svg {...p}>
    <path d="M4 8h3l1.5-2h7L17 8h3v10H4z" />
    <circle cx="12" cy="13" r="3.2" />
  </Svg>
)
export const Grid = (p: P) => (
  <Svg {...p}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
  </Svg>
)
