# Sistema de diseño — Material Design 3 en Escriba Local

## 1. Decisiones de diseño

- **Sin bibliotecas pesadas externas (sin MUI):** se implementó Material Design 3 directamente sobre **Tailwind CSS 4** (`@theme`) y **Lucide React**, evitando añadir cientos de kilobytes al bundle PWA offline.
- **Identidad editorial preservada:** se conservan **Fraunces** (marca), **Plus Jakarta Sans** (interfaz y lectura) y **JetBrains Mono** (marcas de tiempo, tamaños y métricas compactas).
- **Jerarquía tonal (sin abuso de sombras):** el fondo (`surface`), el panel lateral de controles (`surface-container-low`), las pistas de navegación (`surface-container`) y el lienzo principal de texto (`surface-container-lowest`) crean profundidad por tono y bordes sutiles en lugar de sombras pesadas. Las sombras (`md-2`, `md-3`) se reservan para capas flotantes (barra móvil de parada y diálogo de instalación).
- **Geometría M3:** botones principales/tonales/outlined, segmented buttons, chips e indicadores de progreso usan radio completo (`full`), entradas y banners usan `12px` (`md`), contenedores principales `16px` (`lg`) y diálogos `24px` (`xl`).
- **Estados accesibles:** anillos de foco `2px solid primary` visibles con teclado en todos los controles interactivos, contraste AA/AAA en contenedores tonales, soporte `prefers-reduced-motion` y áreas seguras móviles (`pt-safe`, `pb-safe`).

## 2. Tokens principales (`src/index.css`)

| Grupo | Tokens | Valor |
| --- | --- | --- |
| Superficies | `md-surface`, `md-surface-container-low`, `md-surface-container`, `md-surface-container-lowest` | `#FAF8F4`, `#F4F2EC`, `#EEEBE4`, `#FFFFFF` |
| Texto y bordes | `md-on-surface`, `md-on-surface-variant`, `md-outline`, `md-outline-variant` | `#1B1B18`, `#55544E`, `#7A7972`, `#DCD8CF` |
| Primario | `md-primary`, `md-primary-container`, `md-on-primary-container` | `#1E4EB8`, `#DCE6FA`, `#0E2B6B` |
| Secundario | `md-secondary-container`, `md-on-secondary-container` | `#E2E7F0`, `#263041` |
| Terciario / Aviso | `md-tertiary`, `md-tertiary-container`, `md-on-tertiary-container` | `#8A5300`, `#FCE8C5`, `#4A2B00` |
| Error | `md-error`, `md-error-container`, `md-on-error-container` | `#B3261E`, `#F9DEDC`, `#410E0B` |
| Activo / Mic | `md-success`, `md-success-container`, `md-on-success-container` | `#1B6B3A`, `#D8F1E0`, `#0D3B1E` |

## 3. Primitivas compartidas (`src/components/ui/m3.tsx`)

- `M3Button`: variantes `filled`, `tonal`, `outlined`, `text`, `danger`, `danger-tonal` y tamaños `sm`, `md`, `lg` (mínimo 48 px en acciones primarias).
- `M3Surface`: contenedor tonal (`lowest`, `low`, `container`).
- `M3SelectField`: campo desplegable accesible con etiqueta superior.
- `M3SegmentedButtons`: control segmentado M3 conectado (`Continuo/Segmentos`, `Lectura/Dictado`, velocidades).
- `M3LinearProgress`: barra lineal redondeada con roles ARIA (`progressbar`).
- `M3Banner`: aviso tonal semántico (`error`, `warning`, `info`, `success`).

## 4. Archivos modificados

- `index.html` y `src/index.css`
- `src/components/ui/m3.tsx` (nuevo)
- `src/components/TopBar.tsx`, `src/components/PWAInstallButton.tsx`, `src/App.tsx`
- `src/components/MediaDropzone.tsx`, `src/components/ConfigurationPanel.tsx`, `src/components/ProcessingStatus.tsx`, `src/components/TranscriptStudio.tsx`
- `src/components/LiveTranslationStudio.tsx`
- `src/components/TTSConfigPanel.tsx`, `src/components/TTSStudio.tsx`, `src/components/AudioExportPanel.tsx`, `src/components/DictationExercise.tsx`, `src/components/TTSWorkspace.tsx`

## 5. Verificaciones y limitaciones

- Se verifican `tsc --noEmit`, `vite build` y los tests unitarios internos (`tests/liveTranslation.test.ts` y `tests/androidCompatibility.test.ts`).
- No se modificaron workers, lógica de inferencia, colas, IndexedDB, caché ni configuración PWA/Service Worker.
- La comprobación visual en hardware Android físico (incluyendo áreas seguras reales y WebGPU/WASM en móvil) queda pendiente de ejecución en dispositivo real.
