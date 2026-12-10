// Badge KPI (menu Report Karyawan). Nilai & pengaturan diinput HC di dashboard-hris (menu Nilai Badge).
// Palet warna & rumus tampilan sama dengan dashboard-hris src/lib/badgeKpi.ts — ubah keduanya bersamaan.

export const KOMPONEN = ['kinerja', 'marketing', 'perilaku'] as const;
export type KomponenKey = (typeof KOMPONEN)[number];

export const KOMPONEN_LABEL: Record<KomponenKey, string> = {
  kinerja: 'Kinerja',
  marketing: 'Marketing',
  perilaku: 'Perilaku',
};

/** Catatan di bawah rincian nilai (Report Karyawan). Ubah teks ini bila ketentuan HC berubah. */
export const CATATAN_NILAI = '*Nilai bisa maksimum 120';

/** Kunci warna disimpan di kpi_badge.warna; kelas Tailwind ditulis lengkap supaya ikut ter-generate. */
const WARNA_BADGE: Record<string, string> = {
  ungu: 'from-violet-600 to-indigo-600',
  emas: 'from-amber-400 to-yellow-500',
  perak: 'from-slate-400 to-slate-500',
  perunggu: 'from-orange-500 to-amber-700',
  merah: 'from-rose-500 to-rose-600',
  hijau: 'from-emerald-500 to-green-600',
  biru: 'from-sky-500 to-blue-600',
  tosca: 'from-teal-500 to-cyan-600',
  pink: 'from-pink-500 to-fuchsia-600',
  oranye: 'from-orange-400 to-orange-600',
  cokelat: 'from-amber-700 to-stone-700',
  gelap: 'from-slate-600 to-slate-800',
};
const KELAS_WARNA_DEFAULT = 'from-slate-600 to-slate-700';

/** Badge lama dari Excel (sebelum ada kolom warna): warna dari nama. */
const WARNA_BADGE_LAMA: Record<string, string> = {
  platinum: 'ungu',
  gold: 'emas',
  silver: 'perak',
  bronze: 'perunggu',
  'di bawah standar': 'merah',
};

export function kelasWarna(warna: string | null | undefined, namaBadge?: string | null) {
  if (warna && WARNA_BADGE[warna]) return WARNA_BADGE[warna];
  const lama = WARNA_BADGE_LAMA[String(namaBadge ?? '').trim().toLowerCase()];
  return lama ? WARNA_BADGE[lama] : KELAS_WARNA_DEFAULT;
}

export type TingkatBadge = { nama: string; warna: string };
export type Bobot = Record<KomponenKey, number>;

/**
 * Bagian pengaturan bulan (kpi_badge_periode.isi) yang dipakai Great: nilai maksimum & urutan badge.
 * Bobot per karyawan dibaca dari baris kpi_nilai (bobot_*), skor & badge dari kpi_badge — Great tidak menghitung ulang.
 */
export type PengaturanBadge = {
  maks: Record<KomponenKey, number>;
  /** Urut dari badge tertinggi. */
  tingkat: TingkatBadge[];
};

/** null kalau rusak / tidak ada. Format lama ({ komponen, tingkat[].batas }) masih dibaca. */
export function parsePengaturan(isi: unknown): PengaturanBadge | null {
  if (!isi) return null;
  try {
    const obj = JSON.parse(String(isi)) as {
      maks?: Record<string, unknown>;
      komponen?: Record<string, { maks?: unknown }>;
      tingkat?: { nama?: unknown; warna?: unknown; batas?: unknown }[];
    };
    const maks = {} as PengaturanBadge['maks'];
    for (const k of KOMPONEN) {
      const v = Number(obj.maks ? obj.maks[k] : obj.komponen?.[k]?.maks);
      if (!(v > 0)) return null;
      maks[k] = v;
    }
    if (!Array.isArray(obj.tingkat)) return null;
    const tingkat = obj.maks ? obj.tingkat : [...obj.tingkat].sort((a, b) => Number(b.batas) - Number(a.batas));
    return { maks, tingkat: tingkat.map((t) => ({ nama: String(t.nama ?? ''), warna: String(t.warna ?? '') })) };
  } catch {
    return null;
  }
}

export type NilaiKomponen = Record<KomponenKey, number | null>;

/** Bobot yang dikunci di baris kpi_nilai; null kalau belum ada. */
export function bobotDariRow(r: Record<string, unknown>): Bobot | null {
  const out = {} as Bobot;
  for (const k of KOMPONEN) {
    const v = r[`bobot_${k}`];
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return null;
    out[k] = Number(v);
  }
  return out;
}

/** Kontribusi satu komponen ke skor: nilai ÷ maks × bobot. */
export function kontribusi(nilai: number, maks: number, bobot: number) {
  return maks > 0 ? (nilai / maks) * bobot : 0;
}

export function formatAngka(x: number | null | undefined) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '-';
  return x.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** Nilai komponen boleh sampai 4 desimal (95,6153); tanpa nol di belakang. */
export function formatNilai(x: number | null | undefined) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '-';
  return x.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}

export function formatSkor(x: number | null | undefined) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '-';
  return x.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
