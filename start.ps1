param(
    [switch]$Dev,
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "=== FlightPulse AI — Flight Booking Conversion Assistant ===" -ForegroundColor Cyan

if (-not (Test-Path "$RepoRoot\frontend\dist\index.html") -and -not $Dev) {
    Write-Host "[1/2] Building production React SPA..." -ForegroundColor Yellow
    Push-Location "$RepoRoot\frontend"
    npm install
    npm run build
    Pop-Location
}

if ($Dev) {
    Write-Host "Starting Backend (:8000) + Vite Dev Server (:5173)..." -ForegroundColor Green
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$RepoRoot\backend'; python -m uvicorn app.main:app --reload --port 8000"
    Set-Location "$RepoRoot\frontend"
    npm run dev
} else {
    Write-Host "Starting Unified Full-Stack Production Server at http://localhost:$Port ..." -ForegroundColor Green
    Set-Location "$RepoRoot\backend"
    python -m uvicorn app.main:app --host 0.0.0.0 --port $Port
}
