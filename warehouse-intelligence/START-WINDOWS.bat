@echo off
rem Warehouse Intelligence on an ordinary Windows computer. Double-click this file.
rem Everything goes into one folder: %LOCALAPPDATA%\WarehouseIntelligence. To remove it, delete that folder.
setlocal EnableExtensions
title Warehouse Intelligence
set "HOME_DIR=%LOCALAPPDATA%\WarehouseIntelligence"
set "TOOLS=%HOME_DIR%\tools"
set "UV=%TOOLS%\uv.exe"
set "UV_URL=https://github.com/astral-sh/uv/releases/download/0.11.32/uv-x86_64-pc-windows-msvc.zip"
if not defined WI_FROM set "WI_FROM=https://github.com/zaidai-create/Tezdukan-app-cloude/archive/refs/heads/claude/nifty-feynman-fhte9j.zip"
set "UV_CACHE_DIR=%HOME_DIR%\cache"
set "UV_PYTHON_INSTALL_DIR=%HOME_DIR%\python"
set "UV_PROJECT_ENVIRONMENT=%HOME_DIR%\programs"
set "UV_LINK_MODE=copy"

echo.
echo   Warehouse Intelligence
echo.

if /i not "%PROCESSOR_ARCHITECTURE%"=="AMD64" (
  echo   This needs an ordinary 64-bit Windows computer with an Intel or AMD processor.
  goto stop
)
if not exist "%SystemRoot%\System32\curl.exe" (
  echo   This needs Windows 10 or 11.
  goto stop
)
if not exist "%TOOLS%" mkdir "%TOOLS%"

rem --- the program itself: beside this file, or fetched once ------------------------------------------------
set "APP=%~dp0server"
if exist "%APP%\pyproject.toml" goto have_program
set "APP=%HOME_DIR%\app\server"
if not exist "%APP%\pyproject.toml" goto get_program
if exist "%HOME_DIR%\in-use" 2>nul (>>"%HOME_DIR%\in-use" rem) || goto have_program
choice /c YN /t 8 /d N /m "  Look for a newer version first"
if errorlevel 2 goto have_program

:get_program
echo   Getting the program, about 60 MB ...
curl.exe -fL --retry 5 --retry-all-errors --progress-bar -o "%HOME_DIR%\app.zip" "%WI_FROM%"
if errorlevel 1 (
  if exist "%APP%\pyproject.toml" (
    echo   No newer version could be fetched. Going on with the one that is here.
    goto have_program
  )
  echo   The program could not be fetched. Is this computer connected to the internet?
  goto stop
)
if exist "%HOME_DIR%\new" rmdir /s /q "%HOME_DIR%\new"
mkdir "%HOME_DIR%\new"
"%SystemRoot%\System32\tar.exe" -xf "%HOME_DIR%\app.zip" -C "%HOME_DIR%\new" --strip-components 1 "*/warehouse-intelligence/*"
if not exist "%HOME_DIR%\new\warehouse-intelligence\server\pyproject.toml" (
  echo   The file that came is not complete. Please start again.
  goto stop
)
if exist "%HOME_DIR%\app" rmdir /s /q "%HOME_DIR%\app"
move "%HOME_DIR%\new\warehouse-intelligence" "%HOME_DIR%\app" >nul
rmdir /s /q "%HOME_DIR%\new"
del "%HOME_DIR%\app.zip"

:have_program
rem --- what it needs: fetched once, about 400 MB, and kept in the same folder ---------------------------------
if not exist "%UV%" (
  echo   Getting the installer of the Python parts ...
  curl.exe -fL --retry 5 --retry-all-errors --progress-bar -o "%TOOLS%\uv.zip" "%UV_URL%"
  "%SystemRoot%\System32\tar.exe" -xf "%TOOLS%\uv.zip" -C "%TOOLS%"
  del "%TOOLS%\uv.zip" 2>nul
)
if not exist "%UV%" (
  echo   It could not be fetched. Is this computer connected to the internet?
  goto stop
)
if not exist "%SystemRoot%\System32\msvcp140.dll" (
  echo   Windows needs a small part from Microsoft first ^(Visual C++^). Please press Yes when Windows asks.
  curl.exe -fL --retry 5 --progress-bar -o "%TOOLS%\vc_redist.x64.exe" "https://aka.ms/vs/17/release/vc_redist.x64.exe"
  "%TOOLS%\vc_redist.x64.exe" /install /passive /norestart
)
echo   Preparing. The first time this fetches about 400 MB. After that it takes a moment.
"%UV%" sync --quiet --project "%APP%" --python 3.12 --frozen --no-dev --extra try
if errorlevel 1 "%UV%" sync --project "%APP%" --python 3.12 --frozen --no-dev --extra try
if errorlevel 1 (
  echo   Something could not be fetched. Please start again: it goes on where it stopped.
  goto stop
)
"%HOME_DIR%\programs\Scripts\python.exe" -P -m wi start %*
if errorlevel 1 goto stop
exit /b 0

:stop
echo.
if not defined WI_NO_PAUSE pause
exit /b 1
