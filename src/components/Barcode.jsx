import { useMemo } from 'react'
import { encodeCode128B } from '../barcode-code'

export default function Barcode({ value, height = 56, className = '', style }) {
  const cleanValue = String(value ?? '').trim()
  const enc = useMemo(() => encodeCode128B(cleanValue), [cleanValue])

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
          backgroundColor: '#ffffff',
          ...style,
        }}
      >
        باركود غير قابل للترميز
      </div>
    )
  }

  const quietZone = 10
  const viewBoxWidth = enc.total + quietZone * 2

  let x = quietZone
  const rects = enc.bars.map((b, i) => {
    const node = b.bar ? (
      <rect key={i} x={x} y={0} width={b.w} height={1} fill="#000000" />
    ) : null
    x += b.w
    return node
  })

  return (
    <div
      style={{
        width: '100%',
        backgroundColor: '#ffffff',
        padding: '2px 6px',
        borderRadius: 4,
        boxSizing: 'border-box',
      }}
    >
      <svg
        className={className}
        viewBox={`0 0 ${viewBoxWidth} 1`}
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        style={{ display: 'block', width: '100%', height, ...style }}
        role="img"
        aria-label={`باركود ${cleanValue}`}
      >
        <rect x={0} y={0} width={viewBoxWidth} height={1} fill="#ffffff" />
        {rects}
      </svg>
    </div>
  )
}
