import { useMemo } from 'react'
import { encodeCode128B } from '../barcode-code'

export default function Barcode({ value, height = 58, className = '', style }) {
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

  // هامش أبيض جانبي كافٍ (Quiet Zone) لضمان التقاط بداية ونهاية Code 128 بدقة
  const quietZone = 14
  const viewBoxWidth = enc.total + quietZone * 2

  let x = quietZone
  const rects = enc.bars.map((b, i) => {
    const node = b.bar ? (
      <rect key={i} x={x} y={0.04} width={b.w} height={0.92} fill="#000000" />
    ) : null
    x += b.w
    return node
  })

  return (
    <div
      style={{
        width: '100%',
        backgroundColor: '#ffffff',
        padding: '3px 8px',
        borderRadius: 6,
        border: '1px solid #ece8de',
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
