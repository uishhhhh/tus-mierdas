@echo off
cd /d "%~dp0"
call npm install
if errorlevel 1 goto err
call npx cap sync android
if errorlevel 1 goto err
cd android
call gradlew.bat assembleDebug
if errorlevel 1 goto err
echo.
echo LISTO: android\app\build\outputs\apk\debug\app-debug.apk
pause
exit /b 0
:err
echo.
echo Algo ha fallado. Lee el mensaje de arriba (casi siempre es que falta ANDROID_HOME o el SDK Platform 36).
pause
exit /b 1
