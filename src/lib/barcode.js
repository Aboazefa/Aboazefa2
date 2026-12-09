import { openBarcodeCamera, isSupported as cameraSupported } from './_vision-loader'
import { BrowserMultiFormatReader } from '@zxing/browser'
import { DecodeHintType, BarcodeFormat } from '@zxing/library'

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

function buildZxingHints(formats) {
  const hints = new Map()
  hints.set(DecodeHintType.TRY_HARDER, true)

  const formatMap = {
    code_128: BarcodeFormat.CODE_128,
    code_39: BarcodeFormat.CODE_39,
    ean_13: BarcodeFormat.EAN_13,
    ean_8: BarcodeFormat.EAN_8,
    upc_a: BarcodeFormat.UPC_A,
    upc_e: BarcodeFormat.UPC_E,
    qr_code: BarcodeFormat.QR_CODE,
    itf: BarcodeFormat.ITF,
    codabar: BarcodeFormat.CODABAR,
    data_matrix: BarcodeFormat.DATA_MATRIX,
  }

  const possible = (Array.isArray(formats) ? formats : DEFAULT_FORMATS)
    .map((f) => formatMap[String(f).toLowerCase()])
    .filter((v) => v !== undefined)

  if (possible.length) {
    hints.set(DecodeHintType.POSSIBLE_FORMATS, possible)
  }

  return hints
}

export const barcode = {
  isSupported: cameraSupported,

  async scan({ camera = 'back', formats = DEFAULT_FORMATS, onProgress } = {}) {
    const progress = (t) => { if (onProgress) onProgress(t) }

    progress('Opening camera…')
    const stream = await openBarcodeCamera(camera)
    const video = makeVideo(stream)
    await ensureVideoPlaying(video)

    const emitter = makeEmitter()
    let stopped = false

    if (hasNativeDetector()) {
      let detector = null
      try {
        detector = new window.BarcodeDetector({ formats })
      } catch {
        try {
          detector = new window.BarcodeDetector()
        } catch {
          detector = null
        }
      }

      if (detector) {
        let busy = false
        let rafId = null

        function tick() {
          if (stopped) return
          if (!busy && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
            busy = true
            detector.detect(video)
              .then((results) => {
                if (stopped) return
                for (const r of results || []) {
                  emitter.fire(r.rawValue, r.format)
                }
              })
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
            stream.getTracks().forEach((t) => t.stop())
            video.srcObject = null
          },
        }
      }
    }

    const hints = buildZxingHints(formats)
    const reader = new BrowserMultiFormatReader(hints)
    const controls = await reader.decodeFromStream(stream, video, (result) => {
      if (stopped || !result) return
      let format = 'unknown'
      try { format = String(result.getBarcodeFormat()) } catch (_) {}
      emitter.fire(result.getText(), format)
    })

    return {
      video,
      onResult: emitter.onResult,
      stop() {
        if (stopped) return
        stopped = true
        try { controls.stop() } catch (_) {}
        stream.getTracks().forEach((t) => t.stop())
        video.srcObject = null
      },
    }
  },
}
