import { query } from '@/lib/db';

/**
 * Sasaran (penerima) Pengumuman HC & Peraturan Perusahaan per Organisasi, Pangkat, Posisi — diatur HC di
 * dashboard-hris (tabel sasaran_dokumen). Aturannya sama dengan dashboard-hris src/lib/sasaran.ts
 * (sasaranCocokSql) — ubah keduanya bersamaan:
 * - Dokumen tanpa baris sasaran = semua karyawan (termasuk semua dokumen lama).
 * - Kelompok yang dicentang: nilai karyawan harus salah satu centangnya; beberapa kelompok = harus lolos semua.
 * - Nilai karyawan kosong / tidak ada di centang = tidak menerima.
 * - Dicocokkan dengan data karyawan terbaru.
 */
export type TipeDokumen = 'pengumuman' | 'peraturan';

const JENIS = ['organisasi', 'pangkat', 'posisi'] as const;

// Collation eksplisit: tabel karyawan & sasaran_dokumen bisa beda collation.
const cmp = (expr: string) => `CONVERT(${expr} USING utf8mb4) COLLATE utf8mb4_general_ci`;

function sasaranCocokSql(tipe: TipeDokumen, p: string, k: string) {
  return JENIS.map(
    (jenis) => `(
      NOT EXISTS (SELECT 1 FROM sasaran_dokumen s WHERE s.tipe = '${tipe}' AND s.dokumen_id = ${p}.id AND s.jenis = '${jenis}')
      OR EXISTS (
        SELECT 1 FROM sasaran_dokumen s
        WHERE s.tipe = '${tipe}' AND s.dokumen_id = ${p}.id AND s.jenis = '${jenis}'
          AND ${cmp('s.nilai')} = ${cmp(`TRIM(${k}.${jenis})`)}
      )
    )`
  ).join(' AND ');
}

let tabelAda = false;

/**
 * Kondisi SQL "karyawan `k` termasuk sasaran dokumen `p`". Selama dashboard-hris belum membuat tabel
 * sasaran_dokumen (belum di-deploy), hasilnya `1=1` = semua karyawan, seperti sebelum fitur ini.
 */
export async function sasaranSql(tipe: TipeDokumen, p = 'p', k = 'k'): Promise<string> {
  if (!tabelAda) {
    try {
      const rows = (await query(
        `SELECT 1 AS ada FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sasaran_dokumen' LIMIT 1`
      )) as unknown[] | undefined;
      tabelAda = Boolean(rows?.length);
    } catch (error) {
      console.error('[Sasaran] Gagal cek tabel sasaran_dokumen, dianggap belum ada:', error instanceof Error ? error.message : error);
    }
  }
  return tabelAda ? sasaranCocokSql(tipe, p, k) : '1=1';
}
