@echo off
setlocal
chcp 65001 >nul
title ENEM Hub - Modo Local
cd /d "%~dp0"

if not exist "local-app\index.html" (
  if not exist "dist\index.html" (
    echo [AVISO] Voce baixou apenas o codigo-fonte sem a pasta compilada "local-app".
    echo.
    echo Para rodar com 1 clique no Windows sem Node.js:
    echo   1. Abra o app no navegador e clique em "No celular" ou va em "Ajustes".
    echo   2. Clique em "Baixar para Windows Offline (.zip)".
    echo   3. Extraia o arquivo ENEM-Hub-Offline-Windows.zip e execute o iniciar.bat de la.
    echo.
    pause
    exit /b 1
  )
)

echo Iniciando ENEM Hub localmente (sem Node.js)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0local-server.ps1"
if errorlevel 1 (
  echo.
  echo [ERRO] O servidor local foi encerrado inesperadamente.
  pause
)
endlocal
