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

/**
 * قارئ باركود خطي (1D) محلي سريع يعمل على Canvas بدون إنترنت وبدون CDN
 * يقرأ الخطوط السوداء والبيضاء عبر مسح عدة صفوف أفقية في منطقة الإطار
 */
const CODE39_PATTERNS = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw',
  'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn',
  'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww',
  'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn',
  'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw',
  'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '$': 'nwnwnwnnn',
  '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn',
}

const CODE39_REV = Object.fromEntries(
  Object.entries(CODE39_PATTERNS).map(([ch, pat]) => [pat, ch])
)

function decodeCode39FromRow(grayRow, width) {
  // تحويل الصف إلى ثنائي (أسود=1، أبيض=0) باستخدام عتبة ديناميكية
  let minV = 255
  let maxV = 0
  for (let x = 0; x < width; x++) {
    const v = grayRow[x]
    if (v < minV) minV = v
    if (v > maxV) maxV = v
  }
  if (maxV - minV < 45) return null
  const threshold = (minV + maxV) / 2

  const bars = []
  let cur = grayRow[0] < threshold ? 1 : 0
  let len = 1
  for (let x = 1; x < width; x++) {
    const bit = grayRow[x] < threshold ? 1 : 0
    if (bit === cur) {
      len += 1
    } else {
      bars.push({ bit, len })
      cur = bit
      len = 1
    }
  }
  bars.push({ bit: cur, len })

  // إزالة الأطراف البيضاء الخارجية
  while (bars.length && bars[0].bit === 0) bars.shift()
  while (bars.length && bars[bars.length - 1].bit === 0) bars.pop()

  // كل حرف Code 39 يتكون من 9 عناصر (5 أشرطة + 4 فراغات) يليه فراغ فاصل واحد = 10 عناصر
  for (let start = 0; start + 9 <= bars.length; start++) {
    const slice = bars.slice(start, start + 9)
    const widths = slice.map((b) => b.len)
    const avg = widths.reduce((a, b) => a + b, 0) / widths.length
    if (avg < 1.2) continue

    const narrowMax = avg * 1.45
    const pat = widths.map((w) => (w > narrowMax ? 'w' : 'n')).join('')
    if (CODE39_REV[pat] !== '*') continue

    let decoded = ''
    let idx = start
    let ok = true
    while (idx + 9 <= bars.length) {
      const charBars = bars.slice(idx, idx + 9)
      const cWidths = charBars.map((b) => b.len)
      const cAvg = cWidths.reduce((a, b) => a + b, 0) / cWidths.length
      const cThresh = cAvg * 1.45
      const cPat = cWidths.map((w) => (w > cThresh ? 'w' : 'n')).join('')
      const ch = CODE39_REV[cPat]
      if (!ch) {
        ok = false
        break
      }
      if (ch === '*') {
        if (decoded.length > 0) {
          return decoded
        }
      } else {
        decoded += ch
      }
      idx += 10 // تجاوز الـ 9 عناصر + فراغ الفاصل
    }
    if (ok && decoded.length > 0) return decoded
  }

  return null
}

function scanLinearFallback(video, workCanvas) {
  const vw = video.videoWidth
  const vh = video.videoHeight
  if (!vw || !vh) return null

  const cropW = Math.min(vw, Math.max(240, Math.round(vw * 0.84)))
  const cropH = Math.min(vh, Math.max(120, Math.round(vh * 0.45)))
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
    Math.round(cropH * 0.3),
    Math.round(cropH * 0.42),
    Math.round(cropH * 0.5),
    Math.round(cropH * 0.58),
    Math.round(cropH * 0.7),
  ]

  for (const y of sampleRows) {
    if (y < 0 || y >= cropH) continue
    const rowOffset = y * cropW * 4
    for (let x = 0; x < cropW; x++) {
      const i = rowOffset + x * 4
      grayRow[x] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8
    }
    const val = decodeCode39FromRow(grayRow, cropW)
    if (val && val.length >= 2) {
      return { value: val, format: 'code_39' }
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

      const fallbackHit = scanLinearFallback(video, workCanvas)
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
