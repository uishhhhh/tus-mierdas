# TUS MIERDAS: cómo sacar el APK

La app ya está programada. Falta compilarla en tu PC con Windows (necesita Android SDK).

## Lo que hay que instalar (una vez)

1. **Node.js LTS**: https://nodejs.org (versión 22 o superior)
2. **Android Studio**: https://developer.android.com/studio (trae el SDK y el JDK).
   La primera vez que abras el proyecto te pedirá instalar "Android SDK Platform 36". Acepta.

## Compilar (con Android Studio, lo más fiable)

1. Abre una terminal en esta carpeta y ejecuta:
   ```
   npm install
   npx cap sync android
   ```
2. Abre Android Studio → **Open** → elige la carpeta `android` de este proyecto.
3. Espera a que termine "Gradle sync" (la primera vez tarda unos minutos).
4. Menú **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
5. El APK queda en:
   `android\app\build\outputs\apk\debug\app-debug.apk`

## Compilar por línea de comandos (alternativa)

Doble clic en `compilar.bat`. Necesita que Android Studio ya haya descargado el SDK
y que exista la variable de entorno `ANDROID_HOME`
(normalmente `C:\Users\TU_USUARIO\AppData\Local\Android\Sdk`).

## Instalarlo en el móvil

Pásalo al móvil (cable, Drive, lo que sea), ábrelo y acepta "instalar apps de orígenes
desconocidos" cuando Android lo pida. Es un APK de depuración: vale perfectamente para uso personal.

## Configurar la app (primera vez)

Pulsa el icono de ajustes (arriba a la derecha):

- **Calendario**: en Google Calendar (en el ordenador) → Configuración → tu calendario →
  "Integrar el calendario" → copia la "Dirección secreta en formato iCal" y pégala.
  Es de solo lectura. Si se filtra, restablécela desde esa misma pantalla.
- **AEMET**: pide tu clave gratis en https://opendata.aemet.es/centrodedescargas/altaUsuario
  (te llega por email) y pégala.

## Datos de AEMET

- Santiago de Compostela: municipio 15078.
- "El pueblo" = Porto do Son: municipio 15071.
- Si quieres cambiar el pueblo, edita `TOWNS` en `www/js/app.js` y vuelve a compilar.

## Si cambias algo del código

Todo el código de la app está en `www/` (index.html, css/app.css, js/app.js).
Después de tocar algo: `npx cap sync android` y recompila.
