import { openBarcodeCamera, isSupported as cameraSupported } from './_vision-loader'

const RESCAN_COOLDOWN_MS = 1000

const DEFAULT_FORMATS = [
  'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a',
  'upc_e', 'qr_code', 'itf', 'codabar', 'data_matrix',
]

const hasNativeDetector = () =>
  typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function'

function makeVideo(stream) {
  const video = document.createElement('video')
  video.srcObject = stream
  video.setAttribute('playsinline', '')
  video.setAttribute('webkit-playsinline', '')
  video.setAttribute('autoplay', '')
  video.muted = true
  video.playsInline = true
  return video
}

async function ensureVideoPlaying(video) {
  try {
    await video.play()
  } catch (_) {}

  if (video.readyState < 2 || !video.videoWidth) {
    await new Promise((resolve) => {
      const onReady = () => {
        video.removeEventListener('loadedmetadata', onReady)
        video.removeEventListener('canplay', onReady)
        resolve()
      }
      video.addEventListener('loadedmetadata', onReady, { once: true })
      video.addEventListener('canplay', onReady, { once: true })
      setTimeout(resolve, 1500)
    })
    try {
      await video.play()
    } catch (_) {}
  }
}

function makeEmitter() {
  let callback = null
  const lastFired = new Map()
  return {
    onResult(fn) { callback = fn },
    fire(value, format) {
      const normalized = String(value ?? '').trim()
      if (!normalized) return
      const now = Date.now()
      const last = lastFired.get(normalized) || 0
      if (now - last < RESCAN_COOLDOWN_MS) return
      lastFired.set(normalized, now)
      if (callback) callback({ value: normalized, format: format || 'unknown' })
    },
  }
}

// ─────────────────────────────────────────────
// Code 128 local decoder (no internet / no CDN)
// ─────────────────────────────────────────────
const CODE128_PATTERNS = [
  [2,1,2,2,2,2], [2,2,2,1,2,2], [2,2,2,2,2,1], [1,2,1,2,2,3], [1,2,1,3,2,2], [1,3,1,2,2,2],
  [1,2,2,2,1,3], [1,2,2,3,1,2], [1,3,2,2,1,2], [2,2,1,2,1,3], [2,2,1,3,1,2], [2,3,1,2,1,2],
  [1,1,2,2,3,2], [1,2,2,1,3,2], [1,2,2,2,3,1], [1,1,3,2,2,2], [1,2,3,1,2,2], [1,2,3,2,2,1],
  [2,2,3,2,1,1], [2,2,1,1,3,2], [2,2,1,2,3,1], [2,1,3,2,1,2], [2,2,3,1,1,2], [3,1,2,1,3,1],
  [3,1,1,2,2,2], [3,2,1,1,2,2], [3,2,1,2,2,1], [3,1,2,2,1,2], [3,2,2,1,1,2], [3,2,2,2,1,1],
  [2,1,2,1,2,3], [2,1,2,3,2,1], [2,3,2,1,2,1], [1,1,1,3,2,3], [1,3,1,1,2,3], [1,3,1,3,2,1],
  [1,1,2,3,1,3], [1,3,2,1,1,3], [1,3,2,3,1,1], [2,1,1,3,1,3], [2,3,1,1,1,3], [2,3,1,3,1,1],
  [1,1,2,1,3,3], [1,1,2,3,3,1], [1,3,2,1,3,1], [1,1,3,1,2,3], [1,1,3,3,2,1], [1,3,3,1,2,1],
  [3,1,3,1,2,1], [2,1,1,3,3,1], [2,3,1,1,3,1], [2,1,3,1,1,3], [2,1,3,3,1,1], [2,1,3,1,3,1],
  [3,1,1,1,2,3], [3,1,1,3,2,1], [3,3,1,1,2,1], [3,1,2,1,1,3], [3,1,2,3,1,1], [3,3,2,1,1,1],
  [3,1,4,1,1,1], [2,2,1,4,1,1], [4,3,1,1,1,1], [1,1,1,2,2,4], [1,1,1,4,2,2], [1,2,1,1,2,4],
  [1,2,1,4,2,1], [1,4,1,1,2,2], [1,4,1,2,2,1], [1,1,2,2,1,4], [1,1,2,4,1,2], [1,2,2,1,1,4],
  [1,2,2,4,1,1], [1,4,2,1,1,2], [1,4,2,2,1,1], [2,4,1,2,1,1], [2,2,1,1,1,4], [4,1,3,1,1,1],
  [2,4,1,1,1,2], [1,3,4,1,1,1], [1,1,1,2,4,2], [1,2,1,1,4,2], [1,2,1,2,4,1], [1,1,4,2,1,2],
  [1,2,4,1,1,2], [1,2,4,2,1,1], [4,1,1,2,1,2], [4,2,1,1,1,2], [4,2,1,2,1,1], [2,1,2,1,4,1],
  [2,1,4,1,2,1], [4,1,2,1,2,1], [1,1,1,1,4,3], [1,1,1,3,4,1], [1,3,1,1,4,1], [1,1,4,1,1,3],
  [1,1,4,3,1,1], [4,1,1,1,1,3], [4,1,1,3,1,1], [1,1,3,1,4,1], [1,1,4,1,3,1], [3,1,1,1,4,1],
  [4,1,1,1,3,1], [2,1,1,4,1,2], [2,1,1,2,1,4], [2,1,1,2,3,2], [2,3,3,1,1,1,2],
]

function code128ValueToChar(val, charset) {
  if (val < 0 || val > 102) return ''
  if (charset === 'C') {
    return val < 10 ? '0' + val : String(val)
  }
  if (charset === 'A') {
    if (val < 64) return String.fromCharCode(val + 32)
    if (val < 96) return String.fromCharCode(val - 64)
    return ''
  }
  if (val < 96) return String.fromCharCode(val + 32)
  return ''
}

function matchCode128Symbol(bars, unitPx, patternList = CODE128_PATTERNS) {
  let bestIdx = -1
  let bestErr = Infinity
  const len = bars.length
  for (let i = 0; i < patternList.length; i++) {
    const pat = patternList[i]
    if (pat.length !== len) continue
    let err = 0
    for (let j = 0; j < len; j++) {
      const diff = bars[j] - pat[j] * unitPx
      err += diff * diff
    }
    if (err < bestErr) {
      bestErr = err
      bestIdx = i
    }
  }
  return { index: bestIdx, err: bestErr }
}

function decodeCode128FromRow(grayRow, width) {
  // تطبيع التباين محلياً لتقليل أثر الظلال أو الإضاءة المائلة
  const normalized = new Uint8Array(width)
  const win = 24
  for (let x = 0; x < width; x++) {
    const start = Math.max(0, x - win)
    const end = Math.min(width - 1, x + win)
    let lo = 255
    let hi = 0
    for (let k = start; k <= end; k++) {
      const v = grayRow[k]
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    const span = hi - lo
    normalized[x] = span < 35 ? 128 : Math.round(((grayRow[x] - lo) * 255) / span)
  }

  let minV = 255
  let maxV = 0
  for (let x = 0; x < width; x++) {
    const v = normalized[x]
    if (v < minV) minV = v
    if (v > maxV) maxV = v
  }
  if (maxV - minV < 60) return null
  const threshold = (minV + maxV) / 2

  const runs = []
  let cur = normalized[0] < threshold ? 1 : 0
  let len = 1
  for (let x = 1; x < width; x++) {
    const bit = normalized[x] < threshold ? 1 : 0
    if (bit === cur) {
      len += 1
    } else {
      runs.push({ bit, len })
      cur = bit
      len = 1
    }
  }
  runs.push({ bit: cur, len })

  for (let i = 0; i + 5 < runs.length; i++) {
    if (runs[i].bit !== 1) continue
    const start6 = [
      runs[i].len, runs[i + 1].len, runs[i + 2].len,
      runs[i + 3].len, runs[i + 4].len, runs[i + 5].len,
    ]
    const sum11 = start6.reduce((a, b) => a + b, 0)
    const unitPx = sum11 / 11
    if (unitPx < 1.0) continue

    const m = matchCode128Symbol(start6, unitPx)
    if (m.index < 103 || m.index > 105) continue
    if (m.err > unitPx * unitPx * 28) continue

    let charset = m.index === 103 ? 'A' : m.index === 104 ? 'B' : 'C'
    let shiftOnce = false
    let out = ''
    let pos = i + 6
    let steps = 0

    while (pos + 5 < runs.length && steps < 40) {
      steps += 1
      const symBars = [
        runs[pos].len, runs[pos + 1].len, runs[pos + 2].len,
        runs[pos + 3].len, runs[pos + 4].len, runs[pos + 5].len,
      ]
      const symSum = symBars.reduce((a, b) => a + b, 0)
      const localUnit = symSum / 11
      if (localUnit < 0.7) break

      // التحقق من رمز التوقف (7 عناصر) إذا كان متاحاً
      if (pos + 6 < runs.length) {
        const stop7 = [
          runs[pos].len, runs[pos + 1].len, runs[pos + 2].len,
          runs[pos + 3].len, runs[pos + 4].len, runs[pos + 5].len, runs[pos + 6].len,
        ]
        const stopUnit = stop7.reduce((a, b) => a + b, 0) / 13
        const stopMatch = matchCode128Symbol(stop7, stopUnit, [CODE128_PATTERNS[106]])
        if (stopMatch.index === 0 && stopMatch.err <= stopUnit * stopUnit * 32 && out.length >= 2) {
          return out
        }
      }

      const cand = matchCode128Symbol(symBars, localUnit)
      if (cand.index < 0 || cand.err > localUnit * localUnit * 30) break
      if (cand.index === 106) {
        if (out.length >= 2) return out
        break
      }

      // إذا كان الرمز التالي هو رمز التوقف (106 بـ 7 عناصر)، فهذا الرمز الحالي هو رمز التحقق (Checksum)
      if (pos + 12 < runs.length) {
        const afterChecksum7 = [
          runs[pos + 6].len, runs[pos + 7].len, runs[pos + 8].len,
          runs[pos + 9].len, runs[pos + 10].len, runs[pos + 11].len, runs[pos + 12].len,
        ]
        const afterUnit = afterChecksum7.reduce((a, b) => a + b, 0) / 13
        const afterMatch = matchCode128Symbol(afterChecksum7, afterUnit, [CODE128_PATTERNS[106]])
        if (afterMatch.index === 0 && afterMatch.err <= afterUnit * afterUnit * 32 && out.length >= 2) {
          return out
        }
      }

      if (cand.index === 100) {
        charset = 'B'
      } else if (cand.index === 101) {
        charset = 'A'
      } else if (cand.index === 99) {
        charset = 'C'
      } else if (cand.index === 98 && charset !== 'C') {
        shiftOnce = true
      } else {
        const activeSet = shiftOnce ? (charset === 'A' ? 'B' : 'A') : charset
        shiftOnce = false
        out += code128ValueToChar(cand.index, activeSet)
      }

      pos += 6
    }

    if (out.length >= 2) return out
  }

  return null
}

function scanCode128Fallback(video, workCanvas) {
  const vw = video.videoWidth
  const vh = video.videoHeight
  if (!vw || !vh) return null

  const cropW = Math.min(vw, Math.max(280, Math.round(vw * 0.92)))
  const cropH = Math.min(vh, Math.max(160, Math.round(vh * 0.6)))
  const sx = Math.max(0, Math.round((vw - cropW) / 2))
  const sy = Math.max(0, Math.round((vh - cropH) / 2))

  workCanvas.width = cropW
  workCanvas.height = cropH
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, cropW, cropH)
  const imgData = ctx.getImageData(0, 0, cropW, cropH)
  const data = imgData.data
  const grayRow = new Uint8Array(cropW)

  const sampleRows = [
    Math.round(cropH * 0.22),
    Math.round(cropH * 0.32),
    Math.round(cropH * 0.42),
    Math.round(cropH * 0.5),
    Math.round(cropH * 0.58),
    Math.round(cropH * 0.68),
    Math.round(cropH * 0.78),
  ]

  for (const y of sampleRows) {
    if (y < 0 || y >= cropH) continue
    const rowOffset = y * cropW * 4
    for (let x = 0; x < cropW; x++) {
      const i = rowOffset + x * 4
      grayRow[x] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8
    }
    const val128 = decodeCode128FromRow(grayRow, cropW)
    if (val128 && val128.length >= 2) {
      return { value: val128, format: 'code_128' }
    }
  }

  return null
}

export const barcode = {
  isSupported: cameraSupported,

  async scan({ camera = 'back', formats = DEFAULT_FORMATS, onProgress } = {}) {
    const progress = (t) => { if (onProgress) onProgress(t) }

    progress('Opening camera…')
    const stream = await openBarcodeCamera(camera)
    const video = makeVideo(stream)
    await ensureVideoPlaying(video)

    let detector = null
    if (hasNativeDetector()) {
      try {
        detector = new window.BarcodeDetector({ formats })
      } catch {
        try {
          detector = new window.BarcodeDetector()
        } catch {
          detector = null
        }
      }
    }

    const emitter = makeEmitter()
    const workCanvas = document.createElement('canvas')
    let stopped = false
    let busy = false
    let rafId = null

    async function detectFrame() {
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return

      if (detector) {
        try {
          const results = await detector.detect(video)
          if (Array.isArray(results) && results.length > 0) {
            for (const r of results) {
              emitter.fire(r.rawValue, r.format)
            }
            return
          }
        } catch (_) {}
      }

      const fallbackHit = scanCode128Fallback(video, workCanvas)
      if (fallbackHit) {
        emitter.fire(fallbackHit.value, fallbackHit.format)
      }
    }

    function tick() {
      if (stopped) return
      if (!busy) {
        busy = true
        detectFrame()
          .catch(() => {})
          .finally(() => {
            busy = false
          })
      }
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)

    return {
      video,
      onResult: emitter.onResult,
      stop() {
        if (stopped) return
        stopped = true
        if (rafId) cancelAnimationFrame(rafId)
        workCanvas.width = 0
        workCanvas.height = 0
        stream.getTracks().forEach((t) => t.stop())
        video.srcObject = null
      },
    }
  },
}
