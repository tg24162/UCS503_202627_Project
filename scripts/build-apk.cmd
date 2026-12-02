@echo off
rem Builds an installable release APK (arm64-v8a + x86_64) for PrudenceMoney.
rem Run from the project folder in Command Prompt:  scripts\build-apk.cmd
rem Requires: Android Studio (JDK 21 + Android SDK), a JDK 17, and `npm install` done.
rem Long Windows paths in the C++ build are handled by plugins\withShortCmakeObjectPaths.js.

setlocal
for %%I in ("%~dp0..") do set "PROJECT=%%~fI"
if not defined JAVA_HOME set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set NODE_ENV=production

pushd "%PROJECT%"
rem android\ is generated from app.json (Continuous Native Generation); refresh it so
rem config changes always reach the native project.
call npx expo prebuild --platform android --no-install || goto :fail
cd android
rem The React Native Gradle plugin needs a JDK 17 toolchain. Gradle finds installed JDKs
rem (and those in %USERPROFILE%\.jdks) itself; set JDK17_HOME to point at one explicitly.
set "TOOLCHAIN_ARG="
if defined JDK17_HOME set "TOOLCHAIN_ARG=-Porg.gradle.java.installations.paths=%JDK17_HOME%"
rem arm64-v8a covers phones; x86_64 lets the same APK run on Android Studio emulators.
if not defined ARCHS set "ARCHS=arm64-v8a,x86_64"
call .\gradlew.bat assembleRelease -PreactNativeArchitectures=%ARCHS% %TOOLCHAIN_ARG% || goto :fail
popd

if not exist "%PROJECT%\dist" mkdir "%PROJECT%\dist"
copy /Y "%PROJECT%\android\app\build\outputs\apk\release\app-release.apk" "%PROJECT%\dist\PrudenceMoney.apk" >nul || exit /b 1
echo.
echo APK: %PROJECT%\dist\PrudenceMoney.apk
exit /b 0

:fail
popd
echo BUILD FAILED
exit /b 1
