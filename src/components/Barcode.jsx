import { useMemo } from 'react'
import { encodeCode128B } from '../barcode-code'

export default function Barcode({ value, height = 48, className = '', style }) {
  const enc = useMemo(() => encodeCode128B(value), [value])

  if (!enc) {
    return (
      <div
        className={className}
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: '1px dashed rgba(15,76,67,0.25)',
          borderRadius: 6,
          fontSize: 10,
          color: 'rgba(15,76,67,0.45)',
          ...style,
        }}
      >
        باركود غير قابل للترميز
      </div>
    )
  }

  let x = 0
  const rects = enc.bars.map((b, i) => {
    const node = b.bar ? <rect key={i} x={x} y={0} width={b.w} height={1} fill="#111111" /> : null
    x += b.w
    return node
  })

  return (
    <svg
      className={className}
      viewBox={`0 0 ${enc.total} 1`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      style={{ display: 'block', width: '100%', height, ...style }}
      role="img"
      aria-label={`باركود ${value}`}
    >
      {rects}
    </svg>
  )
}
