import { query } from '@/lib/db';
import { gelarSql } from '@/lib/roles';

/**
 * Struktur atasan-bawahan diatur HC di dashboard-hris (menu Struktur & Approval, tabel tim_saya:
 * satu atasan langsung per karyawan). Tingkat boleh dilompati (mis. Manager langsung membawahi Staff).
 */

export type AnggotaTim = {
  id: number;
  nama: string;
  foto: string | null;
  gelar: string;
  nonAktif: boolean;
  atasanId: number;
  atasanNama: string;
  /** 1 = bawahan langsung, 2 = bawahan dari bawahan langsung, dst. */
  tingkat: number;
};

export async function punyaBawahan(managerId: number): Promise<boolean> {
  // JOIN karyawan: baris struktur yang menunjuk karyawan yang sudah dihapus tidak dihitung sebagai bawahan.
  const rows = (await query(
    'SELECT 1 AS ada FROM tim_saya ts JOIN karyawan k ON k.id = ts.anggota_id WHERE ts.manager_id = ? AND k.id <> ? LIMIT 1',
    [managerId, managerId]
  )) as unknown[];
  return rows.length > 0;
}

/**
 * Seluruh tim ke bawah (bawahan langsung, bawahannya lagi, dst.), termasuk karyawan Non-Aktif.
 * UNION (bukan UNION ALL) membuat query berhenti walau data struktur lama sempat berputar.
 */
export async function getTimKeBawah(managerId: number): Promise<AnggotaTim[]> {
  const rows = (await query(
    `WITH RECURSIVE tim (anggota_id) AS (
       SELECT anggota_id FROM tim_saya WHERE manager_id = ?
       UNION
       SELECT ts.anggota_id FROM tim_saya ts JOIN tim t ON ts.manager_id = t.anggota_id
     )
     SELECT k.id, k.nama, k.foto, k.status_karyawan, ${gelarSql('k')} AS gelar,
            ts.manager_id AS atasan_id, m.nama AS atasan_nama
     FROM tim t
     JOIN karyawan k ON k.id = t.anggota_id
     LEFT JOIN tim_saya ts ON ts.anggota_id = k.id
     LEFT JOIN karyawan m ON m.id = ts.manager_id
     WHERE k.id <> ?`,
    [managerId, managerId]
  )) as {
    id: number;
    nama: string | null;
    foto: string | null;
    status_karyawan: string | null;
    gelar: string | null;
    atasan_id: number | null;
    atasan_nama: string | null;
  }[];

  // Satu karyawan bisa muncul dua kali kalau datanya punya dua baris tim_saya; ambil satu saja.
  const byId = new Map<number, AnggotaTim>();
  for (const r of rows) {
    const id = Number(r.id);
    if (byId.has(id)) continue;
    byId.set(id, {
      id,
      nama: r.nama || 'Karyawan',
      foto: r.foto,
      gelar: r.gelar || '',
      nonAktif: r.status_karyawan === 'Non-Aktif',
      atasanId: Number(r.atasan_id) || 0,
      atasanNama: r.atasan_nama || '',
      tingkat: 0,
    });
  }

  // Hitung tingkat dari atasan yang login ke bawah.
  const tingkat = new Map<number, number>([[managerId, 0]]);
  let berubah = true;
  while (berubah) {
    berubah = false;
    for (const a of byId.values()) {
      if (tingkat.has(a.id)) continue;
      const t = tingkat.get(a.atasanId);
      if (t !== undefined) {
        tingkat.set(a.id, t + 1);
        berubah = true;
      }
    }
  }
  for (const a of byId.values()) a.tingkat = tingkat.get(a.id) ?? 1;

  return [...byId.values()];
}
