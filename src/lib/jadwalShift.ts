import { query } from '@/lib/db';

/**
 * Jadwal Shift dikelola dari dashboard-hris (menu Jadwal Shift). Tabel & kolom presensi dibuat oleh
 * migrations/2026-12-11_jadwal_shift.sql (sama dengan dashboard-hris sql/jadwal_shift.sql).
 *
 * Urutan penentuan jadwal karyawan di suatu tanggal (sama dengan dashboard-hris src/lib/jadwalShiftDb.ts):
 *   1. jadwal_shift   : diatur khusus untuk tanggal itu
 *   2. Shift Utama    : shift_karyawan → shift_pola_hari (hari 0 = Minggu) → shift_master
 *   3. Cadangan       : karyawan.jam_jadwal_masuk/pulang kalau diisi, lalu pola default, lalu 08:00
 * Selama migrasi belum dijalankan, absen berjalan seperti sebelumnya (jam_jadwal_masuk atau 08:00, tanpa Pulang Cepat).
 *
 * Aturan hitung sama dengan dashboard-hris src/lib/jadwalShift.ts: kalau salah satu diubah, ubah juga yang lain.
 */

/** Toleransi terlambat: absen sebelum jadwal + 1 menit masih Tepat Waktu (sama untuk semua shift). */
export const TOLERANSI_TERLAMBAT_DETIK = 60;

/** "HH:MM[:SS]" → detik dari 00:00; null untuk kosong / 00:00:00. */
export function keDetik(t: unknown): number | null {
  if (t == null) return null;
  const m = String(t).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const sec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0);
  return sec > 0 ? sec : null;
}

type Baris = Record<string, unknown>;

const jamAtauNull = (v: unknown) => (keDetik(v) === null ? null : String(v));

/** "08:00:00" → "08:00"; kosong → "". */
export function jamPendek(t: unknown) {
  const s = keDetik(t);
  if (s === null) return '';
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

/** Status absen masuk terhadap jadwal. Tanpa jadwal masuk (Libur) = hadir biasa (Tepat Waktu). */
export function hitungMasuk(jadwalMasuk: unknown, jamMasuk: unknown): { status: 'Tepat Waktu' | 'Terlambat'; menitTerlambat: number | null } {
  const j = keDetik(jadwalMasuk);
  const m = keDetik(jamMasuk);
  if (j === null || m === null) return { status: 'Tepat Waktu', menitTerlambat: null };
  if (m >= j + TOLERANSI_TERLAMBAT_DETIK) return { status: 'Terlambat', menitTerlambat: Math.floor((m - j) / 60) };
  return { status: 'Tepat Waktu', menitTerlambat: 0 };
}

/** Pulang sebelum jam pulang shift = Pulang Cepat (tanpa toleransi). Tanpa jam pulang shift = tidak dinilai. */
export function hitungPulang(jadwalPulang: unknown, jamPulang: unknown): { statusPulang: 'Pulang Cepat' | null; menitPulangCepat: number | null } {
  const j = keDetik(jadwalPulang);
  const p = keDetik(jamPulang);
  if (j === null || p === null) return { statusPulang: null, menitPulangCepat: null };
  if (p < j) return { statusPulang: 'Pulang Cepat', menitPulangCepat: Math.ceil((j - p) / 60) };
  return { statusPulang: null, menitPulangCepat: 0 };
}

/** Hari (0 = Minggu) dari YYYY-MM-DD, tidak terpengaruh timezone. */
function hariDariYmd(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export type JadwalAbsen = {
  nama: string;
  masuk: string | null;
  pulang: string | null;
  libur: boolean;
  /** true = diatur HC khusus untuk tanggal itu. */
  diubah: boolean;
};

const KOLOM_PRESENSI = ['jadwal_masuk', 'jadwal_pulang', 'nama_shift', 'menit_terlambat', 'status_pulang', 'menit_pulang_cepat'];
const TABEL = ['shift_master', 'shift_pola', 'shift_pola_hari', 'shift_karyawan', 'jadwal_shift'];

let cacheSiap: { siap: boolean; waktu: number } | null = null;

/** true kalau migrasi Jadwal Shift sudah dijalankan (tabel & kolom presensi ada). Hasil "belum" dicek ulang tiap menit. */
export async function jadwalShiftSiap(): Promise<boolean> {
  if (cacheSiap && (cacheSiap.siap || Date.now() - cacheSiap.waktu < 60_000)) return cacheSiap.siap;
  let siap = false;
  try {
    const kolom: Baris[] = await query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'presensi' AND COLUMN_NAME IN (${KOLOM_PRESENSI.map(() => '?').join(',')})`,
      KOLOM_PRESENSI
    );
    const tabel: Baris[] = await query(
      `SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${TABEL.map(() => '?').join(',')})`,
      TABEL
    );
    siap = Number(kolom?.[0]?.c) === KOLOM_PRESENSI.length && Number(tabel?.[0]?.c) === TABEL.length;
  } catch {
    siap = false;
  }
  cacheSiap = { siap, waktu: Date.now() };
  return siap;
}

function dariMaster(r: Baris, diubah: boolean): JadwalAbsen {
  const libur = Boolean(Number(r.is_libur));
  return {
    nama: String(r.nama || (libur ? 'Libur' : 'Shift')),
    masuk: libur ? null : jamAtauNull(r.jam_masuk),
    pulang: libur ? null : jamAtauNull(r.jam_pulang),
    libur,
    diubah,
  };
}

/** Jadwal karyawan pada tanggal (YYYY-MM-DD, WIB). */
export async function getJadwalAbsen(karyawanId: number, tanggal: string): Promise<JadwalAbsen> {
  const kRows: Baris[] = await query('SELECT jam_jadwal_masuk, jam_jadwal_pulang FROM karyawan WHERE id = ? LIMIT 1', [karyawanId]);
  const lamaMasuk = jamAtauNull(kRows?.[0]?.jam_jadwal_masuk);
  const lamaPulang = jamAtauNull(kRows?.[0]?.jam_jadwal_pulang);

  if (!(await jadwalShiftSiap())) {
    // Perilaku sebelum fitur Jadwal Shift.
    return { nama: 'Default', masuk: lamaMasuk ?? '08:00:00', pulang: null, libur: false, diubah: false };
  }

  const khusus: Baris[] = await query(
    'SELECT nama_shift AS nama, jam_masuk, jam_pulang, is_libur FROM jadwal_shift WHERE karyawan_id = ? AND tanggal = ? LIMIT 1',
    [karyawanId, tanggal]
  );
  if (khusus?.[0]) return dariMaster(khusus[0], true);

  const hari = hariDariYmd(tanggal);
  const utama: Baris[] = await query(
    `SELECT m.nama, m.jam_masuk, m.jam_pulang, m.is_libur
       FROM shift_karyawan sk
       JOIN shift_pola_hari h ON h.pola_id = sk.pola_id AND h.hari = ?
       JOIN shift_master m ON m.id = h.shift_id
      WHERE sk.karyawan_id = ?
      LIMIT 1`,
    [hari, karyawanId]
  );
  if (utama?.[0]) return dariMaster(utama[0], false);

  if (lamaMasuk) return { nama: 'Jadwal Karyawan', masuk: lamaMasuk, pulang: lamaPulang, libur: false, diubah: false };

  const bawaan: Baris[] = await query(
    `SELECT m.nama, m.jam_masuk, m.jam_pulang, m.is_libur
       FROM shift_pola p
       JOIN shift_pola_hari h ON h.pola_id = p.id AND h.hari = ?
       JOIN shift_master m ON m.id = h.shift_id
      WHERE p.is_default = 1
      LIMIT 1`,
    [hari]
  );
  if (bawaan?.[0]) return dariMaster(bawaan[0], false);

  return { nama: 'Default', masuk: '08:00:00', pulang: null, libur: false, diubah: false };
}
