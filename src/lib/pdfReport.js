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

export async function createPdfBlobFromElement(element) {
  if (!element) {
    throw new Error('عنصر التقرير غير متوفر')
  }

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready
    } catch (_) {}
  }
  await waitFrames(2)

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
  const maxPageHeightMm = pageHeight - marginY * 2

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

  clone.querySelectorAll('button, [data-no-pdf="true"]').forEach((el) => el.remove())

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
    const primaryScale = blocks.length > 24 ? 2 : 3
    let currentYmm = marginY
    let isFirstPage = true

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
        if (!isFirstPage && currentYmm > marginY) {
          pdf.addPage()
          currentYmm = marginY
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
            pdf.addPage()
            currentYmm = marginY
          } else {
            currentYmm += actualSliceMm + 3
          }
          isFirstPage = false
        }
        continue
      }

      if (!isFirstPage && currentYmm + blockHeightMm > pageHeight - marginY) {
        pdf.addPage()
        currentYmm = marginY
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
