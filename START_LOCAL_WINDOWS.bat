@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  start "Chytry spajz" http://localhost:8765/
  py -3 -m http.server 8765 --bind 127.0.0.1
  exit /b
)
where python >nul 2>nul
if %errorlevel%==0 (
  start "Chytry spajz" http://localhost:8765/
  python -m http.server 8765 --bind 127.0.0.1
  exit /b
)
echo Pro lokalni test je potreba Python 3. Pro iPhone pouzij GitHub Pages (HTTPS).
pause
