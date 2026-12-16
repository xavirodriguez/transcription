import type {
  LiveAudioEnvironmentDiagnostics,
  MicFailureReason,
  MicPermissionState,
} from '../types/liveTranslation';

interface DocumentPermissionsPolicyLike {
  allowsFeature: (feature: string) => boolean;
}

interface DocumentWithPolicy extends Document {
  permissionsPolicy?: DocumentPermissionsPolicyLike;
  featurePolicy?: DocumentPermissionsPolicyLike;
}

export class MicrophoneCaptureError extends Error {
  public readonly causeType: MicFailureReason;

  constructor(causeType: MicFailureReason, message: string) {
    super(message);
    this.name = 'MicrophoneCaptureError';
    this.causeType = causeType;
  }
}

export function detectEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function detectDocumentMicPolicy(): boolean | null {
  if (typeof document === 'undefined') return null;
  const doc = document as DocumentWithPolicy;
  try {
    if (doc.permissionsPolicy && typeof doc.permissionsPolicy.allowsFeature === 'function') {
      return doc.permissionsPolicy.allowsFeature('microphone');
    }
    if (doc.featurePolicy && typeof doc.featurePolicy.allowsFeature === 'function') {
      return doc.featurePolicy.allowsFeature('microphone');
    }
  } catch {
    return null;
  }
  return null;
}

export function checkLiveAudioEnvironment(): LiveAudioEnvironmentDiagnostics {
  const inIframe = detectEmbeddedFrame();
  const policyAllowsMic = detectDocumentMicPolicy();

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      supported: false,
      inIframe,
      policyAllowsMic,
      permissionState: 'unknown',
      blockingCause: 'unsupported',
      reason: 'El micrófono requiere un contexto seguro (HTTPS o localhost).',
    };
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return {
      supported: false,
      inIframe,
      policyAllowsMic,
      permissionState: 'unknown',
      blockingCause: 'unsupported',
      reason: 'Este navegador no expone la API de micrófono (getUserMedia).',
    };
  }

  if (typeof AudioContext === 'undefined' || typeof AudioWorkletNode === 'undefined') {
    return {
      supported: false,
      inIframe,
      policyAllowsMic,
      permissionState: 'unknown',
      blockingCause: 'unsupported',
      reason:
        'Este navegador no admite AudioWorklet. Actualiza a una versión reciente de Chrome, Edge o Firefox para usar Traducción en directo.',
    };
  }

  if (policyAllowsMic === false) {
    return {
      supported: false,
      inIframe,
      policyAllowsMic: false,
      permissionState: 'denied',
      blockingCause: 'iframe_policy',
      reason: inIframe
        ? 'La vista previa integrada bloquea el acceso al micrófono por política del marco (Permissions Policy). Recarga la vista previa o abre la aplicación en una pestaña independiente.'
        : 'La política de permisos de esta página deshabilita el acceso al micrófono.',
    };
  }

  return {
    supported: true,
    inIframe,
    policyAllowsMic,
    permissionState: 'unknown',
    blockingCause: null,
    reason: null,
  };
}

export async function queryMicrophonePermissionState(): Promise<MicPermissionState> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    if (status.state === 'granted' || status.state === 'prompt' || status.state === 'denied') {
      return status.state;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function inspectLiveMicrophonePermissions(): Promise<LiveAudioEnvironmentDiagnostics> {
  const base = checkLiveAudioEnvironment();
  if (!base.supported) {
    return base;
  }

  const permissionState = await queryMicrophonePermissionState();
  if (permissionState === 'denied') {
    return {
      ...base,
      permissionState,
      blockingCause: 'user_denied',
      reason: base.inIframe
        ? 'El permiso de micrófono figura como denegado para este origen o marco. Habilítalo desde el icono de permisos en la barra del navegador (o abre la app en una pestaña independiente) y pulsa Reintentar permiso.'
        : 'El permiso de micrófono está bloqueado en este navegador. Habilítalo en el icono junto a la URL y pulsa Reintentar permiso.',
    };
  }

  return {
    ...base,
    permissionState,
  };
}

export function classifyMicrophoneError(
  error: unknown,
  context: {
    inIframe: boolean;
    policyAllowsMic: boolean | null;
    permissionState?: MicPermissionState;
  }
): { cause: MicFailureReason; message: string } {
  const errName =
    (typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name?: unknown }).name ?? '')
      : '');
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error ?? '');
  const lowerMsg = rawMessage.toLowerCase();

  if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'SecurityError') {
    if (
      context.policyAllowsMic === false ||
      lowerMsg.includes('policy') ||
      lowerMsg.includes('permissions policy') ||
      lowerMsg.includes('feature policy')
    ) {
      return {
        cause: 'iframe_policy',
        message: context.inIframe
          ? 'El marco integrado bloqueó la solicitud de micrófono sin mostrar diálogo emergente. Recarga la vista previa o abre la aplicación en una pestaña independiente del navegador.'
          : 'La política de seguridad de la página bloqueó el acceso al micrófono.',
      };
    }

    if (lowerMsg.includes('system')) {
      return {
        cause: 'user_denied',
        message:
          'El sistema operativo o el navegador bloqueó el acceso al micrófono. Revisa los permisos de privacidad del micrófono en tu equipo y en el navegador.',
      };
    }

    if (context.inIframe) {
      return {
        cause: 'user_denied',
        message:
          'Permiso de micrófono denegado en la vista integrada (sin diálogo emergente o bloqueado en el origen). Habilita el micrófono en la barra del navegador o abre la aplicación en una pestaña independiente.',
      };
    }

    return {
      cause: 'user_denied',
      message:
        'Permiso de micrófono denegado. Habilita el acceso al micrófono en el icono junto a la barra de direcciones del navegador y vuelve a intentarlo.',
    };
  }

  if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
    return {
      cause: 'no_device',
      message: 'No se detectó ningún micrófono conectado en este equipo.',
    };
  }

  if (errName === 'NotReadableError' || errName === 'TrackStartError') {
    return {
      cause: 'in_use',
      message: 'El micrófono está siendo utilizado por otra aplicación o no se pudo abrir.',
    };
  }

  if (errName === 'OverconstrainedError') {
    return {
      cause: 'unsupported',
      message: 'El micrófono conectado no cumple los parámetros de audio solicitados.',
    };
  }

  return {
    cause: 'other',
    message: rawMessage || 'No se pudo acceder al micrófono local.',
  };
}
