# Guía de despliegue, caché local y pruebas en Android

Toda la información técnica, los comandos de servidor local, el inventario de modelos y el guion de prueba manual se mantienen aquí para dejar la interfaz de la aplicación lo más limpia y minimalista posible.

## Ejecución local portable (escritorio)

### Node.js (con cabeceras COOP/COEP para WASM multi-hilo)

```bash
npm run build && node serve.mjs
```

`serve.mjs` añade `Cross-Origin-Opener-Policy: same-origin` y `Cross-Origin-Embedder-Policy: credentialless` en todas las respuestas y evita cachear `.html`, `.webmanifest` y `sw.js`.

### Python (solo para pruebas rápidas sin multi-hilo WASM)

```bash
python -m http.server 3000 -d dist
```

## Despliegue en HTTPS (Vercel)

El archivo `vercel.json` en la raíz configura:
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: credentialless`
- `X-Content-Type-Options: nosniff`
- `Cache-Control: no-cache` para `/index.html`, `/sw.js` y `/manifest.webmanifest`
- Caché inmutable para `/assets/*`

## Inventario de modelos y licencias

Definido en código en `src/constants/modelCatalog.ts`:

| Tipo | Modelo | Tamaño aprox. | Origen | Licencia |
| --- | --- | --- | --- | --- |
| STT / Live | Whisper Tiny ONNX | ~40 MB | Hugging Face (`onnx-community`) | MIT |
| STT / Live | Whisper Base ONNX | ~75 MB | Hugging Face (`onnx-community`) | MIT |
| STT / Live | Whisper Small ONNX | ~240 MB | Hugging Face (`onnx-community`) | MIT |
| STT (solo escritorio) | Whisper Large v3 Turbo ONNX | ~1 GB | Hugging Face (`onnx-community`) | MIT |
| TTS | Piper SIWIS (`fr_FR`) | ~63 MB | Hugging Face / jsDelivr (phonemizer) | MIT / CC BY 4.0 |
| TTS | Kokoro-82M q8 (`ff_siwis`) | ~88 MB | Hugging Face (`onnx-community`) | Apache-2.0 |
| TTS | Pocket TTS (`estelle`) | ~119 MB | Hugging Face (port comunitario) | Consultar origen |
| TTS | Supertonic 3 (`FR`) | ~207 MB | Hugging Face (`Supertone`) | Consultar origen |
| TTS | Kokoro-82M fp32 (`ff_siwis`) | ~320 MB | Hugging Face (`onnx-community`) | Apache-2.0 |

## Pruebas internas y diagnóstico

- Las pruebas unitarias automatizadas están en `tests/liveTranslation.test.ts` y `tests/androidCompatibility.test.ts`.
- Los módulos internos de perfil de dispositivo, validación de caché y exportación de diagnóstico JSON permanecen en:
  - `src/services/deviceProfile.ts`
  - `src/services/cacheValidation.ts`
  - `src/services/diagnosticExport.ts`
  - `src/constants/modelCatalog.ts`

### Guion manual en Android (audio francés de 30 s)

1. Abrir la PWA desplegada en HTTPS desde Chrome en Android y comprobar `crossOriginIsolated === true` en DevTools (`chrome://inspect`).
2. Instalar la aplicación desde el menú de Chrome o el botón **Instalar**.
3. Transcribir un audio francés fijo de 30 s con Whisper Tiny y luego con Base.
4. Probar **En directo** durante 30 s y comprobar que los permisos y el cambio de pestaña/llamada se gestionan sin perder fragmentos.
5. Probar los cuatro motores TTS (Piper, Kokoro q8, Pocket TTS, Supertonic 3) anotando si cada uno **funciona**, va **lento**, **falla** o **cierra la pestaña**.
6. Activar modo avión y repetir una transcripción y una síntesis ya cacheadas.

> Las métricas en dispositivos Android físicos permanecen **sin verificar** hasta ejecutar este guion en hardware real.
