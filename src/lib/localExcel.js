function escXml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function sheetXml(sheet) {
  const name = escXml(String(sheet?.name || 'Sheet').slice(0, 31))
  const cols = Array.isArray(sheet?.columns) ? sheet.columns : []
  const rows = Array.isArray(sheet?.rows) ? sheet.rows : []

  const headerCells = cols
    .map(
      (c) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escXml(c.header || '')}</Data></Cell>`,
    )
    .join('')

  const dataRows = rows
    .map((r) => {
      const cells = cols
        .map((c, idx) => {
          const raw = Array.isArray(r) ? r[idx] : r?.[c.key]
          const isNum = typeof raw === 'number' && Number.isFinite(raw)
          const type = isNum ? 'Number' : 'String'
          const style = c.align === 'right' ? 'CellRight' : c.align === 'center' ? 'CellCenter' : 'Cell'
          return `<Cell ss:StyleID="${style}"><Data ss:Type="${type}">${escXml(isNum ? raw : raw ?? '')}</Data></Cell>`
        })
        .join('')
      return `<Row>${cells}</Row>`
    })
    .join('\n')

  return `
  <Worksheet ss:Name="${name}" ss:RightToLeft="1">
    <Table>
      <Row ss:Height="24">${headerCells}</Row>
      ${dataRows}
    </Table>
  </Worksheet>`
}

export async function downloadLocalExcel(sheets, fileName = 'report.xls') {
  const safeName = fileName.endsWith('.xlsx')
    ? fileName.replace(/\.xlsx$/i, '.xls')
    : fileName.endsWith('.xls')
      ? fileName
      : `${fileName}.xls`

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal">
      <Alignment ss:Vertical="Center"/>
      <Font ss:FontName="Arial" ss:Size="11"/>
    </Style>
    <Style ss:ID="Header">
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
      <Font ss:FontName="Arial" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#0F4C43" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="Cell">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="CellRight">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="CellCenter">
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    </Style>
  </Styles>
  ${(sheets || []).map(sheetXml).join('\n')}
</Workbook>`

  const blob = new Blob(['\uFEFF', xml], {
    type: 'application/vnd.ms-excel;charset=utf-8',
  })

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], safeName, {
      type: 'application/vnd.ms-excel',
    })
    try {
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: safeName,
          text: safeName,
        })
        return 'shared'
      }
    } catch (err) {
      if (err?.name === 'AbortError') return 'aborted'
    }
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الإكسل'))
    reader.readAsDataURL(blob)
  })

  const a = document.createElement('a')
  a.href = dataUrl
  a.download = safeName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  return 'downloaded'
}
