import { openBarcodeCamera, isSupported as cameraSupported } from './_vision-loader'
import { BrowserMultiFormatReader } from '@zxing/browser'
import { DecodeHintType, BarcodeFormat } from '@zxing/library'

const RESCAN_COOLDOWN_MS = 1200
const SCAN_INTERVAL_MS = 130
const MAX_SCAN_WIDTH = 1280
const CONFIRM_WINDOW_MS = 1500
const REQUIRED_CONFIRMATIONS = 2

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

function triggerHapticFeedback() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(45)
    }
  } catch (_) {}
}

function supportsTorch(track) {
  if (!track || typeof track.getCapabilities !== 'function') return false
  try {
    const caps = track.getCapabilities()
    return Boolean(caps && caps.torch)
  } catch (_) {
    return false
  }
}

function makeConfirmedEmitter() {
  let callback = null
  const lastFired = new Map()
  const candidates = new Map()

  return {
    onResult(fn) {
      callback = fn
    },
    submit(value, format) {
      const normalized = String(value ?? '').trim()
      if (!normalized) return

      const now = Date.now()
      const last = lastFired.get(normalized) || 0
      if (now - last < RESCAN_COOLDOWN_MS) return

      const prev = candidates.get(normalized)
      const count = prev && now - prev.seenAt <= CONFIRM_WINDOW_MS ? prev.count + 1 : 1
      candidates.set(normalized, { count, seenAt: now })

      if (count < REQUIRED_CONFIRMATIONS) return

      candidates.delete(normalized)
      lastFired.set(normalized, now)
      triggerHapticFeedback()
      if (callback) {
        callback({ value: normalized, format: format || 'unknown' })
      }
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

function computeCenterCrop(vw, vh) {
  const cropW = Math.round(vw * 0.84)
  const cropH = Math.round(vh * 0.56)
  const sx = Math.round((vw - cropW) / 2)
  const sy = Math.round((vh - cropH) / 2)

  let outW = cropW
  let outH = cropH
  if (outW > MAX_SCAN_WIDTH) {
    const scale = MAX_SCAN_WIDTH / outW
    outW = MAX_SCAN_WIDTH
    outH = Math.max(1, Math.round(cropH * scale))
  }

  return { sx, sy, cropW, cropH, outW, outH }
}

export const barcode = {
  isSupported: cameraSupported,

  async scan({ camera = 'back', formats = DEFAULT_FORMATS, onProgress } = {}) {
    const progress = (t) => { if (onProgress) onProgress(t) }

    progress('Opening camera…')
    const stream = await openBarcodeCamera(camera)
    const video = makeVideo(stream)
    await ensureVideoPlaying(video)

    const videoTrack = stream.getVideoTracks()[0] || null
    const torchSupported = supportsTorch(videoTrack)
    let torchEnabled = false

    async function setTorch(enabled) {
      if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') return false
      const target = Boolean(enabled)
      try {
        await videoTrack.applyConstraints({
          advanced: [{ torch: target }],
        })
        torchEnabled = target
        return true
      } catch (_) {
        return false
      }
    }

    const emitter = makeConfirmedEmitter()
    const hints = buildZxingHints(formats)
    const reader = new BrowserMultiFormatReader(hints)

    let nativeDetector = null
    if (hasNativeDetector()) {
      try {
        nativeDetector = new window.BarcodeDetector({ formats })
      } catch {
        try {
          nativeDetector = new window.BarcodeDetector()
        } catch {
          nativeDetector = null
        }
      }
    }

    const workCanvas = document.createElement('canvas')
    const ctx = workCanvas.getContext('2d', { willReadFrequently: true })

    let stopped = false
    let busy = false
    let timerId = null

    async function scanFrame() {
      if (stopped || busy || !ctx) return
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return

      busy = true
      try {
        const { sx, sy, cropW, cropH, outW, outH } = computeCenterCrop(
          video.videoWidth,
          video.videoHeight
        )
        if (workCanvas.width !== outW || workCanvas.height !== outH) {
          workCanvas.width = outW
          workCanvas.height = outH
        }

        ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, outW, outH)

        if (nativeDetector) {
          try {
            const nativeResults = await nativeDetector.detect(workCanvas)
            if (Array.isArray(nativeResults) && nativeResults.length > 0) {
              for (const r of nativeResults) {
                emitter.submit(r.rawValue, r.format)
              }
              return
            }
          } catch (_) {}
        }

        try {
          const zxingResult = reader.decodeFromCanvas(workCanvas)
          if (zxingResult && !stopped) {
            let format = 'unknown'
            try { format = String(zxingResult.getBarcodeFormat()) } catch (_) {}
            emitter.submit(zxingResult.getText(), format)
          }
        } catch (_) {}
      } finally {
        busy = false
      }
    }

    timerId = setInterval(() => {
      if (!stopped) {
        scanFrame().catch(() => {})
      }
    }, SCAN_INTERVAL_MS)

    scanFrame().catch(() => {})

    return {
      video,
      torchSupported,
      isTorchEnabled: () => torchEnabled,
      setTorch,
      toggleTorch: () => setTorch(!torchEnabled),
      onResult: emitter.onResult,
      stop() {
        if (stopped) return
        stopped = true
        if (timerId) clearInterval(timerId)
        if (torchEnabled) {
          setTorch(false).catch(() => {})
        }
        try { reader.reset() } catch (_) {}
        workCanvas.width = 0
        workCanvas.height = 0
        stream.getTracks().forEach((t) => t.stop())
        video.srcObject = null
      },
    }
  },
}
