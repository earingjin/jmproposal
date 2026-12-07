# BE-10 확인: 출력된 DOCX·PPTX를 실제 Word·PowerPoint로 열고, 쪽수를 세고, 글자를 고쳐 저장해 본다.
# 사용: powershell -File office.ps1 <docx> <pptx> <결과 json>
param([string]$Docx, [string]$Pptx, [string]$Out)
$ErrorActionPreference = 'Stop'
$r = @{}
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($Docx, $false, $false)
  $r.docxOpened = $true
  $r.docxPages = $doc.ComputeStatistics(2)
  # 쪽마다 첫 제목 줄 → 실제 쪽 번호 (조견표 대조용)
  $heads = @()
  foreach ($p in $doc.Paragraphs) {
    if ($p.OutlineLevel -eq 1) { $heads += @{ text = $p.Range.Text.Trim(); page = $p.Range.Information(3) } }
  }
  $r.headings = $heads
  $tbl = $doc.Tables.Item(1)
  $rows = @()
  for ($i = 2; $i -le $tbl.Rows.Count; $i++) { $rows += @{ name = $tbl.Cell($i, 1).Range.Text.Trim([char]13, [char]7, ' '); pages = $tbl.Cell($i, 4).Range.Text.Trim([char]13, [char]7, ' ') } }
  $r.tocRows = $rows
  $r.docxText = $doc.Content.Text
  $doc.Paragraphs.Item(2).Range.InsertBefore('[수정 시험] ')
  $edited = [IO.Path]::ChangeExtension($Docx, '.edited.docx')
  $doc.SaveAs2($edited)
  $r.docxEdited = $true
  $doc.Close($false)
} catch { $r.docxError = $_.Exception.Message } finally { $word.Quit() }

$ppt = New-Object -ComObject PowerPoint.Application
try {
  $pres = $ppt.Presentations.Open($Pptx, $false, $false, $false)
  $r.pptxOpened = $true
  $r.pptxSlides = $pres.Slides.Count
  $shape = $pres.Slides.Item(2).Shapes.Item(1)
  $shape.TextFrame.TextRange.Text = '[수정 시험] ' + $shape.TextFrame.TextRange.Text
  $edited = [IO.Path]::ChangeExtension($Pptx, '.edited.pptx')
  $pres.SaveAs($edited)
  $r.pptxEdited = $true
  $pres.Close()
} catch { $r.pptxError = $_.Exception.Message } finally { $ppt.Quit() }

$r | ConvertTo-Json -Depth 5 | Out-File -FilePath $Out -Encoding utf8
