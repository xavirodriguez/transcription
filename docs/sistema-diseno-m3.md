# Sistema de diseño — Material Design 3 en Escriba Local

## 1. Decisiones de diseño

- **Material 3 sin librerías pesadas.** El sistema se implementa sobre **Tailwind CSS 4** (`@theme`) y **Lucide React**. No se añade MUI ni otro kit: el bundle de la PWA offline no crece y no se duplica el sistema de temas.
- **Identidad editorial preservada.** **Fraunces** (marca y titulares), **Plus Jakarta Sans** (interfaz y lectura) y **JetBrains Mono** (métricas, marcas de tiempo y overlines). El carácter sobrio se mantiene: nada de degradados, sombras decorativas ni tarjetas anidadas sin propósito.
- **Elevación tonal, no sombras.** La jerarquía se construye con la rampa `surface` → `surface-container-low` → `surface-container-lowest`. Las sombras (`md-1`…`md-4`) se reservan para capas flotantes (barra de parada en móvil, diálogo de instalación).
- **Dos esquemas reales.** El esquema claro (papel cálido + tinta cobalto) y el oscuro se definen con los mismos roles `md-*`; el oscuro se activa con `prefers-color-scheme` y `color-scheme: light dark` para que también se adapten los controles nativos.
- **Ventanas M3.** Los breakpoints de Tailwind se redefinen a las clases de tamaño de Material: `sm` 600 px, `md` 840 px, `lg` 1200 px, `xl` 1600 px. La navegación pasa de pestañas superiores a **barra de navegación inferior** por debajo de 840 px.
- **Estados M3.** Capa de estado reutilizable (`.m3-state`): hover 8 %, foco 10 %, pulsado 12 % con el color `currentColor`, coherente en botones, pestañas, chips, filas y controles de icono.
- **Accesibilidad.** Bordes de campos con `outline` (≥ 3:1 sobre el fondo) en lugar de `outline-variant`; foco visible global de 2 px; etiquetas programáticas en todos los controles (`role="switch"`, `aria-pressed`, `aria-label`, `aria-describedby` en ayudas); áreas de 44–48 px en móvil; `prefers-reduced-motion` respetado; `env(safe-area-inset-*)` en cabecera, barra inferior y contenido.

## 2. Tokens (`src/index.css`)

| Grupo | Tokens | Claro | Oscuro |
| --- | --- | --- | --- |
| Superficies | `md-surface`, `surface-dim`, `surface-bright` | `#FAF8F4` `#ECEAE3` `#FFFEFC` | `#141310` `#0F0E0C` `#3A3832` |
| Contenedores | `surface-container-lowest/low/container/high/highest` | `#FFFFFF` `#F4F2EC` `#EEEBE4` `#E8E4DC` `#E1DCD3` | `#0E0D0B` `#1C1B17` `#201F1A` `#2B2924` `#36342E` |
| Texto y bordes | `on-surface`, `on-surface-variant`, `outline`, `outline-variant` | `#1B1B18` `#55544E` `#7A7972` `#DCD8CF` | `#E9E5DB` `#CBC5B6` `#969080` `#4A473D` |
| Primario | `primary`, `on-primary`, `primary-container`, `on-primary-container` | `#1E4EB8` `#FFFFFF` `#DCE6FA` `#0E2B6B` | `#B3C5FF` `#0B2A75` `#25439C` `#DBE2FF` |
| Secundario | `secondary-container`, `on-secondary-container` | `#E2E7F0` `#263041` | `#3F4759` `#DBE3F8` |
| Terciario | `tertiary`, `tertiary-container`, `on-tertiary-container` | `#8A5300` `#FCE8C5` `#4A2B00` | `#FFB95C` `#6B4300` `#FFDDB3` |
| Error | `error`, `on-error`, `error-container`, `on-error-container` | `#B3261E` `#FFFFFF` `#F9DEDC` `#410E0B` | `#FFB4AB` `#690005` `#93000A` `#FFDAD6` |
| Éxito / micrófono | `success`, `success-container`, `on-success-container` | `#1B6B3A` `#D8F1E0` `#0D3B1E` | `#7ADBA0` `#0F4A28` `#B8F0CD` |
| Inversos | `inverse-surface`, `inverse-on-surface`, `inverse-primary` | `#31302B` `#F4F2EC` `#B3C5FF` | `#E9E5DB` `#31302B` `#1E4EB8` |

Otros grupos:

- **Forma:** `radius-md-xs` 4 · `sm` 8 · `md` 12 · `lg` 16 · `xl` 28 · `full`.
- **Elevación:** `shadow-md-1` … `shadow-md-4` (con valores propios en oscuro).
- **Movimiento:** `ease-md-standard`, `ease-md-emphasized`, `duration-md-short/medium/long` (150/250/400 ms).
- **Tipografía:** `.md-typescale-*` (display-small, headline-medium/small, title-large/medium/small, body-large/medium/small, label-large/medium/small) + `.md-overline` editorial en mono.

## 3. Primitivas compartidas

### `src/components/ui/m3.tsx`

| Componente | Uso |
| --- | --- |
| `M3Button` | Variantes `filled`, `tonal` (secondary-container), `outlined` y `text` (etiqueta primaria), `danger`, `danger-tonal`; tamaños `sm`/`md`/`lg`. |
| `M3IconButton` | Acción solo-icono con `aria-label` y `title`; variantes `standard`, `filled`, `tonal`, `outlined`. |
| `M3Surface` | Contenedor tonal (`surface`, `lowest`, `low`, `container`) con borde opcional. |
| `M3StepCard` | Tarjeta tonal de paso con overline numérico (`01`, `02`…) y título; estructura los paneles de configuración. |
| `M3SelectField` | Campo desplegable con etiqueta, chevrón propio, ayuda asociada por `aria-describedby` y estado deshabilitado. |
| `M3Switch` | Interruptor M3 (`role="switch"`) con pista de 52×32 px y pulgar animado. Sustituye a los checkboxes nativos. |
| `M3Slider` | Deslizador continuo con pista rellena (`--m3-slider-fill`), valor en mono y etiqueta asociada. |
| `M3SegmentedButtons` | Control segmentado conectado para vistas, velocidades y calidad de MP3. |
| `M3Chip` | Chip de filtro para los textos de estudio. |
| `M3LinearProgress` | Barra determinada o indeterminada (`value={null}`) con atributos ARIA. |
| `M3Banner` | Aviso tonal (`error`, `warning`, `info`, `success`) con icono opcional; sin borde ni sombra. |
| `M3EmptyState` | Estado vacío homogéneo (icono en contenedor tonal, título, descripción y acciones). |

### Otros

- `src/components/ui/M3AudioPlayer.tsx`: reproductor propio (botón filled de 48 px, deslizador de posición y tiempos en mono) que envuelve un `<audio>` accesible y expone su `ref` para búsquedas externas (saltos por segmento, bucle).
- `src/components/WorkspaceHeader.tsx`: cabecera de módulo (`overline` + `h1` + descripción + metadatos), una por cada experiencia.

## 4. Composición por módulos

- **Transcribir:** distribución de productividad en dos columnas (`320/344 px` + lienzo) desde 840 px. El panel izquierdo encadena `01 Archivo` (zona de arrastre o ficha del archivo con reproductor) y `02 Modelo y motor` (modelo, idioma, motor, interruptor de marcas de tiempo, acción principal y limpieza de caché). El progreso aparece como tarjeta propia bajo la configuración. El lienzo `Transcripción` agrupa cambio de vista, acciones de exportación y edición.
- **En directo:** experiencia centrada en la captura. La tarjeta `01 Micrófono` contiene el botón circular de captura (filled → error al grabar), estado textual con `aria-live`, cronómetro, medidor de nivel y avisos de cola; `02 Ajustes` agrupa idioma, modelo y motor (colapsable en móvil durante la sesión). En móvil, la parada rápida flota por encima de la barra de navegación.
- **Voz (FR):** estudio de síntesis. `01 Motor de voz` reúne modelo (con recomendación del perfil), voz, velocidad, pausas y caché por motor; el lienzo `Texto` incluye chips de preset, editor, contador y errores con acciones de recuperación. Al generar, la sección `Resultado` integra reproductor, velocidad, modo lectura/dictado, segmentos, panel `Exportar` (WAV, calidad MP3, guardar en biblioteca) e historial. Sin audio, el lienzo muestra un estado vacío en lugar de colapsar.

## 5. Archivos modificados

- `index.html`, `src/index.css`
- `src/components/ui/m3.tsx`, `src/components/ui/M3AudioPlayer.tsx` (nuevo), `src/components/WorkspaceHeader.tsx` (nuevo)
- `src/App.tsx`, `src/components/TopBar.tsx`, `src/components/PWAInstallButton.tsx`
- `src/components/MediaDropzone.tsx`, `src/components/ConfigurationPanel.tsx`, `src/components/ProcessingStatus.tsx`, `src/components/TranscriptStudio.tsx`
- `src/components/LiveTranslationStudio.tsx`
- `src/components/TTSConfigPanel.tsx`, `src/components/TTSStudio.tsx`, `src/components/TTSWorkspace.tsx`, `src/components/AudioExportPanel.tsx`, `src/components/DictationExercise.tsx`
- `docs/sistema-diseno-m3.md`

No se modifican workers, motores de inferencia, colas, IndexedDB, caché, service worker ni contratos de tipos.

## 6. Verificación

- `npx tsc --noEmit` — sin errores.
- `npm run build` — compilación de producción y generación del service worker correctas.
- `bun test tests` — 15/15 pruebas superadas.
- Revisión en navegador (Chromium, 1280×900, 880×900 y 390×844; claro y oscuro): estados vacíos de los tres módulos, archivo cargado con reproductor, transcripción real con Whisper Tiny (progreso → resultado editable → vista de segmentos → envío a Voz), error de micrófono ausente en «En directo», error de texto vacío en Voz, generación real con Kokoro q8 (resultado, reproductor, dictado), exportación MP3 con FFmpeg.wasm (aviso de éxito) y comprobación de que no hay desbordamiento horizontal a 390 px.
- Feedback de exportación: hasta ahora los mensajes de éxito/cancelación de MP3 y WAV no se mostraban; ahora se presentan como avisos tonales.

## 7. Limitaciones

- La captura con micrófono real y los estados de sesión prolongada (`listening`, recuperación de sesión, permiso concedido) no se pudieron ejercitar en el navegador automatizado por carecer de dispositivo de entrada; el flujo de error correspondiente sí se verificó.
- La comprobación en Android físico (áreas seguras reales, WebGPU/WASM en móvil) sigue pendiente de dispositivo real.
- El contraste y la reducción de movimiento se han ajustado por tokens y reglas CSS; no se ha ejecutado una auditoría automática con lector de pantalla.
