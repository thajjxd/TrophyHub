@echo off
cd /d "%~dp0"
echo ============================================================
echo   TrophyHub - Gerando Instalador Windows (Setup .exe)
echo ============================================================
echo.
echo [1/2] Empacotando backend Python (PyInstaller) + icone + PresentMon...
".venv\Scripts\python.exe" build_backend.py
if errorlevel 1 (
    echo ERRO ao empacotar o backend Python.
    exit /b 1
)

echo.
echo [2/2] Compilando frontend e gerando TrophyHub-Setup.exe (electron-builder)...
pushd desktop
call npm run dist:win
set BUILD_ERR=%errorlevel%
popd
if not "%BUILD_ERR%"=="0" (
    echo ERRO ao gerar o instalador Electron.
    exit /b %BUILD_ERR%
)

echo.
echo ============================================================
echo   SUCESSO! Instalador gerado na pasta: release\
echo ============================================================
dir /b release\*.exe release\*.yml 2>nul
