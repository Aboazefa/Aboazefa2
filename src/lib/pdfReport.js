import { jsPDF } from 'jspdf'
import html2canvas from 'html2canvas'

export async function createPdfBlobFromElement(element) {
  const canvas = await html2canvas(element, {
    scale: 1.5,
    useCORS: false,
    allowTaint: true,
    backgroundColor: '#ffffff',
    logging: false,
    imageTimeout: 5000,
    ignoreElements: (el) => el?.tagName === 'IMG' && !el?.complete,
  })

  const imgData = canvas.toDataURL('image/jpeg', 0.92)
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  })

  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const margin = 8
  const usableWidth = pageWidth - margin * 2
  const usableHeight = (canvas.height * usableWidth) / canvas.width

  let heightLeft = usableHeight
  let position = margin

  pdf.addImage(imgData, 'JPEG', margin, position, usableWidth, usableHeight)
  heightLeft -= pageHeight - margin * 2

  while (heightLeft > 0) {
    position = heightLeft - usableHeight + margin
    pdf.addPage()
    pdf.addImage(imgData, 'JPEG', margin, position, usableWidth, usableHeight)
    heightLeft -= pageHeight - margin * 2
  }

  return pdf.output('blob')
}
