import { jsPDF } from 'jspdf'
import html2canvas from 'html2canvas'

function waitFrames(count = 2) {
  return new Promise((resolve) => {
    let i = 0
    function step() {
      i += 1
      if (i >= count) resolve()
      else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
}

function imageElementToDataUrl(imgEl) {
  try {
    if (!imgEl || !imgEl.complete) return null
    const w = imgEl.naturalWidth || imgEl.width
    const h = imgEl.naturalHeight || imgEl.height
    if (!w || !h) return null

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(imgEl, 0, 0, w, h)
    return {
      dataUrl: canvas.toDataURL('image/png'),
      naturalWidth: w,
      naturalHeight: h,
    }
  } catch (_) {
    return null
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة'))
    reader.readAsDataURL(blob)
  })
}

function getImageDimensionsFromDataUrl(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      resolve({
        dataUrl,
        naturalWidth: img.naturalWidth || img.width || 1200,
        naturalHeight: img.naturalHeight || img.height || 180,
      })
    }
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
}

async function resolveBannerInfo(rootElement) {
  const candidates = [
    rootElement?.querySelector('img[src*="clean-water-banner"]'),
    document.querySelector('img[src*="clean-water-banner"]'),
  ].filter(Boolean)

  for (const imgEl of candidates) {
    const captured = imageElementToDataUrl(imgEl)
    if (captured) return captured
  }

  const paths = [
    './clean-water-banner.jpg',
    'clean-water-banner.jpg',
    '/clean-water-banner.jpg',
  ]

  for (const path of paths) {
    try {
      const res = await fetch(path)
      if (!res.ok) continue
      const blob = await res.blob()
      if (!blob || !blob.type.startsWith('image/')) continue
      const dataUrl = await blobToDataUrl(blob)
      if (!dataUrl.startsWith('data:image/')) continue
      const info = await getImageDimensionsFromDataUrl(dataUrl)
      if (info) return info
    } catch (_) {
      // جرّب المسار التالي
    }
  }

  return createFallbackBannerDataUrl()
}

function createFallbackBannerDataUrl() {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 240
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    const grad = ctx.createLinearGradient(0, 0, canvas.width, 0)
    grad.addColorStop(0, '#0f4c5c')
    grad.addColorStop(1, '#1f7a5c')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 56px sans-serif'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillText('Clean Water', canvas.width - 64, canvas.height / 2 - 18)

    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.font = '32px sans-serif'
    ctx.fillText('تقرير معتمد — Clean Water', canvas.width - 64, canvas.height / 2 + 36)

    return {
      dataUrl: canvas.toDataURL('image/png'),
      naturalWidth: canvas.width,
      naturalHeight: canvas.height,
    }
  } catch (_) {
    return null
  }
}

function drawPageHeaderBanner(pdf, bannerInfo, marginX, topY, usableWidth) {
  if (!bannerInfo?.dataUrl || !bannerInfo.naturalWidth || !bannerInfo.naturalHeight) {
    return 0
  }
  const ratio = bannerInfo.naturalHeight / bannerInfo.naturalWidth
  const bannerHeightMm = Math.min(20, Math.max(12, usableWidth * ratio))
  pdf.addImage(
    bannerInfo.dataUrl,
    'PNG',
    marginX,
    topY,
    usableWidth,
    bannerHeightMm,
    undefined,
    'NONE'
  )
  return bannerHeightMm + 3
}

async function waitForImages(root) {
  const imgs = Array.from(root.querySelectorAll('img'))
  if (!imgs.length) return
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise((resolve) => {
          if (img.complete && img.naturalWidth > 0) return resolve()
          const done = () => resolve()
          const timer = setTimeout(done, 2500)
          img.addEventListener('load', () => { clearTimeout(timer); done() }, { once: true })
          img.addEventListener('error', () => { clearTimeout(timer); done() }, { once: true })
        })
    )
  )
}

export async function createPdfBlobFromElement(element) {
  if (!element) {
    throw new Error('عنصر التقرير غير متوفر')
  }

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready
    } catch (_) {}
  }

  await waitForImages(element)
  await waitFrames(2)

  const bannerInfo = await resolveBannerInfo(element)

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })

  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const marginX = 8
  const marginY = 10
  const usableWidth = pageWidth - marginX * 2

  const headerOffsetMm = drawPageHeaderBanner(pdf, bannerInfo, marginX, marginY, usableWidth)
  const contentStartYmm = marginY + headerOffsetMm
  const maxPageHeightMm = pageHeight - contentStartYmm - marginY

  const wrapper = document.createElement('div')
  wrapper.style.position = 'fixed'
  wrapper.style.left = '0'
  wrapper.style.top = '0'
  wrapper.style.width = '960px'
  wrapper.style.background = '#ffffff'
  wrapper.style.direction = 'rtl'
  wrapper.style.opacity = '0'
  wrapper.style.pointerEvents = 'none'
  wrapper.style.zIndex = '-1'
  wrapper.style.overflow = 'hidden'

  const clone = element.cloneNode(true)
  clone.style.width = '100%'
  clone.style.maxWidth = '100%'
  clone.style.boxSizing = 'border-box'
  clone.style.background = '#ffffff'
  clone.style.direction = 'rtl'
  clone.style.letterSpacing = '0px'
  clone.style.wordSpacing = 'normal'
  clone.style.fontVariantLigatures = 'normal'
  clone.style.overflow = 'visible'
  clone.style.fontFamily = "'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Tahoma', 'Arial', sans-serif"

  clone
    .querySelectorAll('button, [data-no-pdf="true"], [aria-label*="menu" i], [aria-label*="قائمة"]')
    .forEach((el) => el.remove())

  clone.querySelectorAll('img').forEach((img) => {
    const src = String(img.getAttribute('src') || '')
    if (src.includes('clean-water-banner')) {
      const box = img.parentElement
      if (box && box.children.length === 1) {
        box.remove()
      } else {
        img.remove()
      }
    }
  })

  clone.querySelectorAll('*').forEach((el) => {
    if (!(el instanceof HTMLElement)) return
    el.style.letterSpacing = '0px'
    el.style.wordSpacing = 'normal'
    el.style.fontVariantLigatures = 'normal'
    el.style.boxSizing = 'border-box'
    el.style.maxWidth = '100%'

    if (el.tagName === 'SVG' || el.closest('svg')) {
      el.style.overflow = 'hidden'
    } else if (el.style.overflow !== 'hidden') {
      el.style.overflow = 'visible'
      el.style.textOverflow = 'clip'
    }

    if (el.tagName === 'P' || el.tagName === 'SPAN' || el.tagName === 'DIV') {
      el.style.minWidth = '0'
    }
    if (el.tagName === 'TABLE') {
      el.style.width = '100%'
      el.style.borderCollapse = 'collapse'
    }
    if (el.tagName === 'TR' || el.tagName === 'THEAD' || el.tagName === 'TBODY') {
      el.style.breakInside = 'avoid'
      el.style.pageBreakInside = 'avoid'
    }
  })

  wrapper.appendChild(clone)
  document.body.appendChild(wrapper)

  try {
    await waitFrames(2)

    const blocks = Array.from(clone.children).filter((el) => {
      if (!(el instanceof HTMLElement)) return false
      const rect = el.getBoundingClientRect()
      return rect.height > 2 && rect.width > 2
    })

    const isGrid = clone.style.display === 'grid' || element.style.display === 'grid'
    const targets = !isGrid && blocks.length > 0 ? blocks : [clone]
    const primaryScale = blocks.length > 35 ? 2 : 3
    let currentYmm = contentStartYmm
    let isFirstPage = true

    function startNewPage() {
      pdf.addPage()
      const nextOffset = drawPageHeaderBanner(pdf, bannerInfo, marginX, marginY, usableWidth)
      currentYmm = marginY + nextOffset
      isFirstPage = false
    }

    for (const block of targets) {
      let canvas = null
      try {
        canvas = await html2canvas(block, {
          scale: primaryScale,
          useCORS: false,
          allowTaint: true,
          backgroundColor: '#ffffff',
          logging: false,
          imageTimeout: 5000,
          ignoreElements: (el) => {
            if (el?.tagName === 'IMG' && !el?.complete) return true
            return false
          },
        })
      } catch (canvasErr) {
        canvas = await html2canvas(block, {
          scale: 2,
          useCORS: false,
          allowTaint: true,
          backgroundColor: '#ffffff',
          logging: false,
          imageTimeout: 5000,
          ignoreElements: (el) => {
            if (el?.tagName === 'IMG' && !el?.complete) return true
            if (el?.tagName === 'svg' || el?.tagName === 'SVG') return true
            return false
          },
        })
        if (!canvas && canvasErr) throw canvasErr
      }

      if (!canvas || !canvas.width || !canvas.height) continue

      const blockHeightMm = (canvas.height * usableWidth) / canvas.width
      const imgData = canvas.toDataURL('image/png')

      if (blockHeightMm > maxPageHeightMm) {
        if (!isFirstPage && currentYmm > contentStartYmm) {
          startNewPage()
        }

        let remainingMm = blockHeightMm
        let sourceYPx = 0
        const pxPerMm = canvas.height / blockHeightMm

        while (remainingMm > 0) {
          const availableMm = pageHeight - currentYmm - marginY
          const sliceMm = Math.min(remainingMm, availableMm)
          const slicePx = Math.max(1, Math.round(sliceMm * pxPerMm))

          const sliceCanvas = document.createElement('canvas')
          sliceCanvas.width = canvas.width
          sliceCanvas.height = Math.min(slicePx, canvas.height - sourceYPx)

          const ctx = sliceCanvas.getContext('2d')
          ctx.imageSmoothingEnabled = true
          ctx.imageSmoothingQuality = 'high'
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height)
          ctx.drawImage(
            canvas,
            0,
            sourceYPx,
            canvas.width,
            sliceCanvas.height,
            0,
            0,
            sliceCanvas.width,
            sliceCanvas.height
          )

          const actualSliceMm = (sliceCanvas.height * usableWidth) / sliceCanvas.width
          pdf.addImage(
            sliceCanvas.toDataURL('image/png'),
            'PNG',
            marginX,
            currentYmm,
            usableWidth,
            actualSliceMm
          )

          sourceYPx += sliceCanvas.height
          remainingMm -= actualSliceMm

          if (remainingMm > 0) {
            startNewPage()
          } else {
            currentYmm += actualSliceMm + 3
          }
          isFirstPage = false
        }
        continue
      }

      if (!isFirstPage && currentYmm + blockHeightMm > pageHeight - marginY) {
        startNewPage()
      }

      pdf.addImage(imgData, 'PNG', marginX, currentYmm, usableWidth, blockHeightMm)
      currentYmm += blockHeightMm + 3
      isFirstPage = false
    }

    return pdf.output('blob')
  } finally {
    if (wrapper.parentNode) {
      wrapper.parentNode.removeChild(wrapper)
    }
  }
}
