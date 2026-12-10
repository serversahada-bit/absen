'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { nextForcedLogoutAt } from '@/lib/time';

// Pengecekan ulang paling lama tiap 1 jam, supaya timer panjang tidak meleset bila tab sempat tertidur.
const MAX_TIMER_MS = 60 * 60 * 1000;
// Sedikit jeda setelah jadwal, agar server pasti sudah menganggap sesi berakhir saat halaman login dimuat.
const GRACE_MS = 1000;
// Halaman login.
const LOGIN_PATH = '/';

/**
 * Mengeluarkan pengguna tepat saat logout paksa Sabtu 10:00 WIB, termasuk bila halaman
 * sedang didiamkan. Halaman login lalu menampilkan "Sesi berakhir, silakan login kembali"
 * karena cookie sesi lama masih terbawa tetapi sudah tidak berlaku.
 */
export default function SessionWatcher() {
  const pathname = usePathname();
  // Jadwal logout berikutnya (epoch ms, jam server) selama ada sesi aktif; null bila tidak.
  const cutoffRef = useRef<number | null>(null);
  // Selisih jam server dikurangi jam perangkat.
  const offsetRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkRef = useRef<() => void>(() => {});

  useEffect(() => {
    const check = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      const cutoff = cutoffRef.current;
      if (cutoff === null) return;

      const remaining = cutoff + GRACE_MS - (Date.now() + offsetRef.current);
      if (remaining <= 0) {
        cutoffRef.current = null;
        window.location.replace(LOGIN_PATH);
        return;
      }
      timerRef.current = setTimeout(check, Math.min(remaining, MAX_TIMER_MS));
    };
    checkRef.current = check;

    // HP yang terkunci atau tab di latar belakang bisa menahan timer; cek ulang saat kembali dibuka.
    const onResume = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    window.addEventListener('focus', onResume);

    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('pageshow', onResume);
      window.removeEventListener('focus', onResume);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // Pasang jadwal saat halaman dimuat, atau saat pindah halaman selama belum terpasang
  // (mis. baru login dari halaman login tanpa muat ulang).
  useEffect(() => {
    if (pathname === LOGIN_PATH) {
      // Di halaman login tidak ada sesi yang perlu diawasi.
      cutoffRef.current = null;
      checkRef.current();
      return;
    }
    if (cutoffRef.current !== null) return;
    let cancelled = false;

    (async () => {
      try {
        const sentAt = Date.now();
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        const receivedAt = Date.now();
        const data = await res.json();
        if (cancelled || !data.authenticated || typeof data.serverTime !== 'number') return;

        offsetRef.current = data.serverTime - (sentAt + receivedAt) / 2;
        cutoffRef.current = nextForcedLogoutAt(data.serverTime);
        checkRef.current();
      } catch {
        // Jaringan gagal: coba lagi saat pindah halaman berikutnya.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  return null;
}
