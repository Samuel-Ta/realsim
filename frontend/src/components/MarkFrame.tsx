import { useState, type MouseEvent } from 'react'
import type { MarkKey, Point } from '../types'

// One video frame with the student's marks drawn on top. The SVG's viewBox is
// the video's own pixel size, so marks and tracked points are stored and
// drawn in video pixels regardless of how large the frame is displayed.

const LOUPE = 140 // px, on screen
const ZOOM = 4

const MARK_LABELS: Record<MarkKey, string> = {
  ball: 'ball',
  ruler_a: 'A',
  ruler_b: 'B',
  table_edge: 'edge',
  floor: 'floor',
}

interface Props {
  src: string
  width: number
  height: number
  marks: Partial<Record<MarkKey, Point>>
  active: MarkKey | null
  tracked?: { x: (number | null)[]; y: (number | null)[] }
  suggest?: Point | null // where RealSim thinks the ball is: a hint, the student still clicks
  onMark: (p: Point) => void
}

export default function MarkFrame({ src, width, height, marks, active, tracked, suggest, onMark }: Props) {
  const [hover, setHover] = useState<{ sx: number; sy: number; w: number; h: number } | null>(null)

  const toVideo = (e: MouseEvent<SVGSVGElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * width, y: ((e.clientY - r.top) / r.height) * height }
  }

  const k = width / 960 // keep marks a sensible size on large videos
  const { ruler_a: a, ruler_b: b, table_edge: edge, floor } = marks

  return (
    <div className="mark-frame">
      <img src={src} alt="Video frame for marking" draggable={false} />
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={active ? 'marking' : undefined}
        onClick={(e) => active && onMark(toVideo(e))}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setHover({ sx: e.clientX - r.left, sy: e.clientY - r.top, w: r.width, h: r.height })
        }}
        onMouseLeave={() => setHover(null)}
      >
        {tracked && (
          <g className="tracked">
            {tracked.x.map((x, i) =>
              x === null || tracked.y[i] === null ? null : <circle key={i} cx={x} cy={tracked.y[i]!} r={2.5 * k} />,
            )}
          </g>
        )}
        {suggest && (
          <g className="suggest">
            <circle cx={suggest.x} cy={suggest.y} r={26 * k} strokeWidth={3 * k} />
            <text x={suggest.x + 32 * k} y={suggest.y + 5 * k} fontSize={15 * k}>
              the ball? click it
            </text>
          </g>
        )}
        {a && b && <line className="ruler-line" x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={2 * k} />}
        {edge && floor && (
          <line className="origin-line" x1={edge.x} y1={edge.y} x2={edge.x} y2={floor.y} strokeWidth={1.5 * k} />
        )}
        {(Object.keys(marks) as MarkKey[]).map((key) => {
          const p = marks[key]!
          return (
            <g key={key} className="mark">
              <circle cx={p.x} cy={p.y} r={6 * k} strokeWidth={2 * k} />
              <line x1={p.x - 10 * k} x2={p.x + 10 * k} y1={p.y} y2={p.y} strokeWidth={1 * k} />
              <line x1={p.x} x2={p.x} y1={p.y - 10 * k} y2={p.y + 10 * k} strokeWidth={1 * k} />
              <text x={p.x + 10 * k} y={p.y - 10 * k} fontSize={14 * k}>
                {MARK_LABELS[key]}
              </text>
            </g>
          )
        })}
      </svg>
      {active && hover && (
        <div
          className="loupe"
          aria-hidden
          style={{
            width: LOUPE,
            height: LOUPE,
            left: Math.min(hover.sx + 18, hover.w - LOUPE),
            top: hover.sy - LOUPE - 18 < 0 ? hover.sy + 18 : hover.sy - LOUPE - 18,
            backgroundImage: `url(${src})`,
            backgroundSize: `${hover.w * ZOOM}px ${hover.h * ZOOM}px`,
            backgroundPosition: `${LOUPE / 2 - hover.sx * ZOOM}px ${LOUPE / 2 - hover.sy * ZOOM}px`,
          }}
        />
      )}
    </div>
  )
}
