param(
  [Parameter(Mandatory = $true)]
  [string]$ImagePath
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Emit-Json($obj) {
  $json = $obj | ConvertTo-Json -Depth 6 -Compress
  [Console]::Out.WriteLine($json)
}

try {
  if (-not (Test-Path -LiteralPath $ImagePath)) {
    Emit-Json @{ ok = $false; error = 'Image file not found.' }
    exit 0
  }

  Add-Type -AssemblyName System.Runtime.WindowsRuntime

  $null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrResult, Windows.Media.Ocr, ContentType = WindowsRuntime]

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  function Await-WinRt($asyncOp, [Type]$resultType) {
    $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($asyncOp))
    try {
      return $task.GetAwaiter().GetResult()
    }
    catch {
      if ($_.Exception.InnerException) {
        throw $_.Exception.InnerException
      }
      throw
    }
  }

  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) {
    Emit-Json @{ ok = $false; error = 'Windows OCR language pack is unavailable.' }
    exit 0
  }

  # Read bytes directly into an in-memory WinRT stream (avoids StorageFile broker quirks).
  $bytes = [System.IO.File]::ReadAllBytes($ImagePath)
  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  try {
    $writer = New-Object Windows.Storage.Streams.DataWriter($stream.GetOutputStreamAt(0))
    $writer.WriteBytes($bytes)
    $null = Await-WinRt ($writer.StoreAsync()) ([uint32])
    $null = Await-WinRt ($writer.FlushAsync()) ([bool])
    $writer.DetachStream() | Out-Null
    $writer.Dispose()
    $stream.Seek(0)

    $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    try {
      $ocrResult = Await-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

      $linesOut = @()
      foreach ($line in $ocrResult.Lines) {
        $wordsOut = @()
        foreach ($word in $line.Words) {
          $r = $word.BoundingRect
          $wordsOut += @{
            text   = $word.Text
            x      = [Math]::Round($r.X)
            y      = [Math]::Round($r.Y)
            width  = [Math]::Round($r.Width)
            height = [Math]::Round($r.Height)
          }
        }
        $linesOut += @{
          text  = $line.Text
          words = $wordsOut
        }
      }

      $textJoined = ($linesOut | ForEach-Object { $_.text }) -join "`n"

      Emit-Json @{
        ok       = $true
        text     = $textJoined
        language = $engine.RecognizerLanguage.LanguageTag
        lines    = $linesOut
      }
    }
    finally {
      $bitmap.Dispose()
    }
  }
  finally {
    $stream.Dispose()
  }
}
catch {
  $msg = $_.Exception.Message
  if ($_.Exception.InnerException) {
    $msg = "$msg | $($_.Exception.InnerException.Message)"
  }
  Emit-Json @{ ok = $false; error = $msg }
  exit 0
}
