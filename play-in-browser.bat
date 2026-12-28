@echo off
setlocal EnableExtensions DisableDelayedExpansion
call "%~dp0launch-game.bat" --browser %*
exit /b %ERRORLEVEL%
