import { useCallback, useEffect, useRef, useState } from 'react';

const PWA_PREFS_KEY = 'xray_dice_pwa_prefs_v1';

interface PWAPrefs {
  keepScreenAwake: boolean;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

function loadPWAPrefs(): PWAPrefs {
  try {
    const raw = localStorage.getItem(PWA_PREFS_KEY);
    if (!raw) return { keepScreenAwake: false };
    const parsed = JSON.parse(raw) as Partial<PWAPrefs>;
    return {
      keepScreenAwake: Boolean(parsed.keepScreenAwake),
    };
  } catch {
    return { keepScreenAwake: false };
  }
}

export function usePWASettings(onNotify?: (message: string) => void) {
  const [keepScreenAwake, setKeepScreenAwake] = useState<boolean>(
    () => loadPWAPrefs().keepScreenAwake,
  );
  const [wakeLockSupported] = useState<boolean>(
    () => typeof navigator !== 'undefined' && 'wakeLock' in navigator,
  );
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  // Persist preference
  useEffect(() => {
    try {
      localStorage.setItem(PWA_PREFS_KEY, JSON.stringify({ keepScreenAwake }));
    } catch {
      // ignore storage errors
    }
  }, [keepScreenAwake]);

  // Listen for new Service Worker update events emitted by main.tsx
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ updateSW?: (reloadPage?: boolean) => Promise<void> }>)
        .detail;
      if (detail?.updateSW) {
        updateSWRef.current = detail.updateSW;
      }
      setUpdateAvailable(true);
    };
    window.addEventListener('pwa-update-available', handler);
    return () => window.removeEventListener('pwa-update-available', handler);
  }, []);

  // Manage Screen Wake Lock while enabled and tab is visible
  useEffect(() => {
    let active = true;

    const releaseLock = async () => {
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // ignore release errors
        }
      }
    };

    const requestLock = async () => {
      if (!active || !keepScreenAwake || !wakeLockSupported) return;
      if (document.visibilityState !== 'visible') return;
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      try {
        const nav = navigator as unknown as {
          wakeLock: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
        };
        const sentinel = await nav.wakeLock.request('screen');
        if (!active) {
          await sentinel.release();
          return;
        }
        wakeLockRef.current = sentinel;
      } catch {
        // Browser may reject wake lock (e.g., low battery or iframe restriction).
      }
    };

    if (keepScreenAwake) {
      void requestLock();
    } else {
      void releaseLock();
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && keepScreenAwake) {
        void requestLock();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      void releaseLock();
    };
  }, [keepScreenAwake, wakeLockSupported]);

  const toggleKeepScreenAwake = useCallback(() => {
    setKeepScreenAwake((prev) => {
      const next = !prev;
      onNotify?.(
        next
          ? wakeLockSupported
            ? 'เปิดป้องกันหน้าจอดับขณะสแกนแล้ว'
            : 'เบราว์เซอร์นี้ไม่รองรับการล็อกหน้าจอให้สว่างค้าง'
          : 'ปิดป้องกันหน้าจอดับแล้ว',
      );
      return next;
    });
  }, [onNotify, wakeLockSupported]);

  const checkForUpdate = useCallback(async () => {
    if (!('serviceWorker' in navigator)) {
      onNotify?.('เบราว์เซอร์นี้ไม่รองรับ Service Worker สำหรับ PWA');
      return;
    }
    setCheckingUpdate(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        onNotify?.('ยังไม่มี Service Worker ลงทะเบียน (เปิดในเบราว์เซอร์มือถือโดยตรง)');
        return;
      }
      await reg.update();
      if (reg.waiting || updateAvailable) {
        setUpdateAvailable(true);
        onNotify?.('พบเวอร์ชันใหม่ กดอัปเดตแอปได้เลย');
      } else {
        onNotify?.('แอปเป็นเวอร์ชันล่าสุดแล้ว');
      }
    } catch {
      onNotify?.('ไม่สามารถตรวจสอบอัปเดตได้ในขณะนี้');
    } finally {
      setCheckingUpdate(false);
    }
  }, [onNotify, updateAvailable]);

  const applyUpdate = useCallback(async () => {
    if (updateSWRef.current) {
      await updateSWRef.current(true);
      return;
    }
    const reg = await navigator.serviceWorker?.getRegistration();
    reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    window.location.reload();
  }, []);

  const clearOfflineCache = useCallback(async () => {
    setClearingCache(true);
    try {
      let deletedCount = 0;
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
        deletedCount = keys.length;
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      setUpdateAvailable(false);
      onNotify?.(
        deletedCount > 0
          ? `ล้างแคชออฟไลน์ ${deletedCount} รายการเรียบร้อยแล้ว`
          : 'ล้างแคชเรียบร้อยแล้ว',
      );
    } catch {
      onNotify?.('ไม่สามารถล้างแคชออฟไลน์ได้ในขณะนี้');
    } finally {
      setClearingCache(false);
    }
  }, [onNotify]);

  return {
    keepScreenAwake,
    wakeLockSupported,
    updateAvailable,
    checkingUpdate,
    clearingCache,
    toggleKeepScreenAwake,
    checkForUpdate,
    applyUpdate,
    clearOfflineCache,
  };
}
