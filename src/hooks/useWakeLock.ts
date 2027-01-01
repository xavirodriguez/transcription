import { useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
  removeEventListener: (type: 'release', listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export interface WakeLockState {
  supported: boolean;
  active: boolean;
}

/**
 * Mantiene la pantalla encendida durante la escucha activa en Android cuando
 * Screen Wake Lock API está disponible, reintentando al volver a primer plano.
 */
export function useWakeLock(enabled: boolean): WakeLockState {
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const [supported] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & NavigatorWithWakeLock;
    return typeof nav.wakeLock?.request === 'function';
  });
  const [active, setActive] = useState<boolean>(false);

  useEffect(() => {
    if (!supported) return;
    const nav = navigator as Navigator & NavigatorWithWakeLock;
    let cancelled = false;

    const releaseCurrent = async () => {
      const current = sentinelRef.current;
      sentinelRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // Ignorar errores al liberar
        }
      }
      if (!cancelled) {
        setActive(false);
      }
    };

    const requestLock = async () => {
      if (!enabled || cancelled || !nav.wakeLock || document.visibilityState !== 'visible') {
        return;
      }
      if (sentinelRef.current && !sentinelRef.current.released) {
        return;
      }
      try {
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release().catch(() => {});
          return;
        }
        const handleRelease = () => {
          sentinel.removeEventListener('release', handleRelease);
          if (sentinelRef.current === sentinel) {
            sentinelRef.current = null;
          }
          if (!cancelled) {
            setActive(false);
          }
        };
        sentinel.addEventListener('release', handleRelease);
        sentinelRef.current = sentinel;
        setActive(true);
      } catch {
        if (!cancelled) {
          setActive(false);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && enabled) {
        void requestLock();
      }
    };

    if (enabled) {
      void requestLock();
      document.addEventListener('visibilitychange', handleVisibilityChange);
    } else {
      void releaseCurrent();
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void releaseCurrent();
    };
  }, [enabled, supported]);

  return { supported, active };
}
