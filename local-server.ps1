param(
  [int]$StartPort = 3000
)

$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LocalAppCandidate = Join-Path $RootDir 'local-app'
$DistFallbackCandidate = Join-Path $RootDir 'dist'
if (Test-Path -LiteralPath (Join-Path $LocalAppCandidate 'index.html')) {
  $DistDir = [System.IO.Path]::GetFullPath($LocalAppCandidate)
} else {
  $DistDir = [System.IO.Path]::GetFullPath($DistFallbackCandidate)
}
$DataDir = [System.IO.Path]::GetFullPath((Join-Path $RootDir 'data'))
$UploadsDir = [System.IO.Path]::GetFullPath((Join-Path $DataDir 'uploads'))
$BackupsDir = [System.IO.Path]::GetFullPath((Join-Path $RootDir 'Backups ENEM'))
$SqlitePath = Join-Path $DataDir 'enem-local.sqlite'

foreach ($dir in @($DistDir, $DataDir, $UploadsDir, $BackupsDir)) {
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
}

function Test-PortFree {
  param([int]$Port)
  try {
    $tcp = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
    $tcp.Start()
    $tcp.Stop()
    return $true
  } catch {
    return $false
  }
}

$Port = $StartPort
for ($p = $StartPort; $p -le ($StartPort + 20); $p++) {
  if (Test-PortFree -Port $p) {
    $Port = $p
    break
  }
}

$Listener = [System.Net.HttpListener]::new()
$LanEnabled = $false

try {
  $Listener.Prefixes.Add("http://+:$Port/")
  $Listener.Start()
  $LanEnabled = $true
} catch {
  try { $Listener.Close() } catch {}
  $Listener = [System.Net.HttpListener]::new()
  $Listener.Prefixes.Add("http://localhost:$Port/")
  $Listener.Start()
  $LanEnabled = $false
}

$LocalUrl = "http://localhost:$Port"
$LanUrls = [System.Collections.Generic.List[string]]::new()
$LanUrls.Add($LocalUrl)

if ($LanEnabled) {
  try {
    $ips = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
      Where-Object {
        $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and
        -not [System.Net.IPAddress]::IsLoopback($_) -and
        -not $_.IPAddressToString.StartsWith('169.254.')
      }
    foreach ($ip in $ips) {
      $LanUrls.Add("http://$($ip.IPAddressToString):$Port")
    }
  } catch {}
}

$MimeTypes = @{
  '.html'        = 'text/html; charset=utf-8'
  '.js'          = 'application/javascript; charset=utf-8'
  '.mjs'         = 'application/javascript; charset=utf-8'
  '.css'         = 'text/css; charset=utf-8'
  '.json'        = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.wasm'        = 'application/wasm'
  '.svg'         = 'image/svg+xml'
  '.png'         = 'image/png'
  '.jpg'         = 'image/jpeg'
  '.jpeg'        = 'image/jpeg'
  '.ico'         = 'image/x-icon'
  '.woff'        = 'font/woff'
  '.woff2'       = 'font/woff2'
  '.txt'         = 'text/plain; charset=utf-8'
  '.pdf'         = 'application/pdf'
}

function Send-Bytes {
  param(
    [System.Net.HttpListenerResponse]$Response,
    [int]$StatusCode,
    [string]$ContentType,
    [byte[]]$Bytes
  )
  $Response.StatusCode = $StatusCode
  $Response.ContentType = $ContentType
  $Response.Headers['Cache-Control'] = 'no-store'
  $Response.ContentLength64 = $Bytes.LongLength
  $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
  $Response.OutputStream.Close()
}

function Send-Json {
  param(
    [System.Net.HttpListenerResponse]$Response,
    [int]$StatusCode,
    [object]$Payload
  )
  $json = $Payload | ConvertTo-Json -Compress -Depth 6
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  Send-Bytes -Response $Response -StatusCode $StatusCode -ContentType 'application/json; charset=utf-8' -Bytes $bytes
}

function Read-RequestBytes {
  param([System.Net.HttpListenerRequest]$Request)
  $ms = [System.IO.MemoryStream]::new()
  try {
    $Request.InputStream.CopyTo($ms)
    return $ms.ToArray()
  } finally {
    $ms.Dispose()
  }
}

function Write-AtomicFile {
  param([string]$TargetPath, [byte[]]$Bytes)
  $tmp = "$TargetPath.tmp"
  [System.IO.File]::WriteAllBytes($tmp, $Bytes)
  if (Test-Path -LiteralPath $TargetPath) {
    Remove-Item -LiteralPath $TargetPath -Force
  }
  Move-Item -LiteralPath $tmp -Destination $TargetPath -Force
}

Write-Host ''
Write-Host '======================================================'
Write-Host '  ENEM Hub rodando localmente (100% nativo, sem Node)'
Write-Host '======================================================'
Write-Host "  Navegador : $LocalUrl/"
if ($LanUrls.Count -gt 1) {
  foreach ($u in $LanUrls) {
    if ($u -ne $LocalUrl) {
      Write-Host "  Celular   : $u"
    }
  }
}
Write-Host "  Dados     : $DataDir"
Write-Host "  Backups   : $BackupsDir"
Write-Host '  Feche esta janela ou pressione Ctrl+C para encerrar.'
Write-Host ''

try {
  Start-Process "$LocalUrl/"
} catch {}

try {
  while ($Listener.IsListening) {
    $context = $Listener.GetContext()
    $req = $context.Request
    $res = $context.Response

    try {
      $rawPath = $req.Url.AbsolutePath
      $method = $req.HttpMethod.ToUpperInvariant()

      if ($rawPath -eq '/api/health' -and $method -eq 'GET') {
        $ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        Send-Json -Response $res -StatusCode 200 -Payload @{ ok = $true; time = $ts; engine = 'local-static' }
        continue
      }

      if ($rawPath -eq '/api/__disk/network-info' -and $method -eq 'GET') {
        Send-Json -Response $res -StatusCode 200 -Payload @{ port = $Port; localUrls = @($LanUrls) }
        continue
      }

      if ($rawPath -eq '/api/__disk/db') {
        if ($method -eq 'GET') {
          if (Test-Path -LiteralPath $SqlitePath) {
            $bytes = [System.IO.File]::ReadAllBytes($SqlitePath)
            Send-Bytes -Response $res -StatusCode 200 -ContentType 'application/octet-stream' -Bytes $bytes
          } else {
            $res.StatusCode = 204
            $res.OutputStream.Close()
          }
          continue
        }
        if ($method -eq 'PUT') {
          $bytes = Read-RequestBytes -Request $req
          Write-AtomicFile -TargetPath $SqlitePath -Bytes $bytes
          Send-Json -Response $res -StatusCode 200 -Payload @{ ok = $true; bytes = $bytes.Length }
          continue
        }
      }

      if ($rawPath -eq '/api/__disk/uploads') {
        if ($method -eq 'GET') {
          $names = @(Get-ChildItem -LiteralPath $UploadsDir -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name)
          $json = ConvertTo-Json -InputObject $names -Compress
          $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
          Send-Bytes -Response $res -StatusCode 200 -ContentType 'application/json; charset=utf-8' -Bytes $bytes
          continue
        }
        if ($method -eq 'DELETE') {
          Get-ChildItem -LiteralPath $UploadsDir -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
          Send-Json -Response $res -StatusCode 200 -Payload @{ ok = $true }
          continue
        }
      }

      if ($rawPath.StartsWith('/api/__disk/uploads/')) {
        $name = [System.IO.Path]::GetFileName([System.Uri]::UnescapeDataString($rawPath.Substring('/api/__disk/uploads/'.Length)))
        if ([string]::IsNullOrWhiteSpace($name)) {
          $res.StatusCode = 400
          $res.OutputStream.Close()
          continue
        }
        $target = Join-Path $UploadsDir $name
        if ($method -eq 'GET') {
          if (Test-Path -LiteralPath $target) {
            $bytes = [System.IO.File]::ReadAllBytes($target)
            Send-Bytes -Response $res -StatusCode 200 -ContentType 'application/octet-stream' -Bytes $bytes
          } else {
            $res.StatusCode = 404
            $res.OutputStream.Close()
          }
          continue
        }
        if ($method -eq 'PUT') {
          $bytes = Read-RequestBytes -Request $req
          Write-AtomicFile -TargetPath $target -Bytes $bytes
          Send-Json -Response $res -StatusCode 200 -Payload @{ ok = $true }
          continue
        }
        if ($method -eq 'DELETE') {
          if (Test-Path -LiteralPath $target) {
            Remove-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
          }
          Send-Json -Response $res -StatusCode 200 -Payload @{ ok = $true }
          continue
        }
      }

      if ($rawPath.StartsWith('/api/__disk/backups/')) {
        $name = [System.IO.Path]::GetFileName([System.Uri]::UnescapeDataString($rawPath.Substring('/api/__disk/backups/'.Length)))
        if ([string]::IsNullOrWhiteSpace($name)) {
          $res.StatusCode = 400
          $res.OutputStream.Close()
          continue
        }
        $target = Join-Path $BackupsDir $name
        if ($method -eq 'GET') {
          if (Test-Path -LiteralPath $target) {
            $bytes = [System.IO.File]::ReadAllBytes($target)
            Send-Bytes -Response $res -StatusCode 200 -ContentType 'application/octet-stream' -Bytes $bytes
          } else {
            $res.StatusCode = 404
            $res.OutputStream.Close()
          }
          continue
        }
        if ($method -eq 'PUT') {
          $bytes = Read-RequestBytes -Request $req
          Write-AtomicFile -TargetPath $target -Bytes $bytes
          Send-Json -Response $res -StatusCode 200 -Payload @{ ok = $true }
          continue
        }
        if ($method -eq 'DELETE') {
          if (Test-Path -LiteralPath $target) {
            Remove-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
          }
          Send-Json -Response $res -StatusCode 200 -Payload @{ ok = $true }
          continue
        }
      }

      if ($rawPath.StartsWith('/api/')) {
        Send-Json -Response $res -StatusCode 404 -Payload @{ error = @{ code = 'NOT_FOUND'; message = 'Endpoint local não disponível' } }
        continue
      }

      # Static files + SPA fallback from dist/
      $relPath = [System.Uri]::UnescapeDataString($rawPath.TrimStart('/'))
      if ([string]::IsNullOrWhiteSpace($relPath)) {
        $relPath = 'index.html'
      }
      $candidate = [System.IO.Path]::GetFullPath((Join-Path $DistDir $relPath))
      if (-not $candidate.StartsWith($DistDir, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
        $candidate = Join-Path $DistDir 'index.html'
      }

      $ext = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
      $ct = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
      $fileBytes = [System.IO.File]::ReadAllBytes($candidate)
      $res.StatusCode = 200
      $res.ContentType = $ct
      if ($ext -eq '.html') {
        $res.Headers['Cache-Control'] = 'no-cache'
      }
      $res.ContentLength64 = $fileBytes.LongLength
      $res.OutputStream.Write($fileBytes, 0, $fileBytes.Length)
      $res.OutputStream.Close()
    } catch {
      try {
        $res.StatusCode = 500
        $res.OutputStream.Close()
      } catch {}
    }
  }
} finally {
  try { $Listener.Stop() } catch {}
  try { $Listener.Close() } catch {}
}
