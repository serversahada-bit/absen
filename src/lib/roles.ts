// Pangkat = tingkatan karyawan, diisi HC di HRIS (daftar dikunci). Aturan yang sama ada di dashboard-hris/src/lib/pangkat.ts
// (hak approve, gelar tampilan) — ubah keduanya bersamaan.
const PANGKAT_LIST = ['staff', 'koordinator', 'spv', 'manager'];
// Koordinator ikut approve: ada SPV tanpa Manager yang atasannya Koordinator HC, dan Koordinator yang membawahi Staff.
const PANGKAT_APPROVER = ['koordinator', 'spv', 'manager'];

/**
 * Boleh approve izin/lembur anggota timnya.
 * - Pangkat sudah diisi (salah satu dari daftar): Koordinator, SPV & Manager.
 * - Pangkat kosong / di luar daftar (masa transisi): pakai aturan lama dari Jabatan.
 * - Kolom peran tetap seperti dulu.
 */
export function isManagerRole(peran?: string | null, jabatan?: string | null, pangkat?: string | null): boolean {
  const peranLower = (peran || '').toLowerCase();
  if (['manager', 'spv', 'supervisor'].includes(peranLower)) return true;

  const pangkatLower = (pangkat || '').trim().toLowerCase();
  if (PANGKAT_LIST.includes(pangkatLower)) return PANGKAT_APPROVER.includes(pangkatLower);

  const jabatanLower = (jabatan || '').toLowerCase();
  return jabatanLower.includes('manager') || jabatanLower.includes('spv') || jabatanLower.includes('supervisor');
}

export function isItCoordinatorRole(peran?: string | null, jabatan?: string | null): boolean {
  const peranLower = (peran || '').toLowerCase();
  const jabatanLower = (jabatan || '').toLowerCase();
  return peranLower.includes('koordinator it') || jabatanLower.includes('koordinator it');
}

type DataGelar = {
  pangkat?: string | null;
  organisasi?: string | null;
  posisi?: string | null;
  jabatan?: string | null;
};

/**
 * Gelar yang ditampilkan: "Manager Marketing", "SPV Customer Service", "Koordinator Advertiser";
 * Staff / pangkat kosong tetap pakai Jabatan. Manager hanya mengisi Organisasi, SPV/Koordinator Organisasi + Posisi,
 * jadi Jabatan lama mereka (masih tersimpan) tidak dipakai. Sama dengan gelarSql di bawah dan dashboard-hris gelarTampilan.
 */
export function gelarTampilan(k: DataGelar): string {
  const p = (k.pangkat || '').trim().toLowerCase();
  const org = (k.organisasi || '').trim();
  const pos = (k.posisi || '').trim();
  const jab = (k.jabatan || '').trim();
  if (p === 'manager') return org ? `Manager ${org}` : 'Manager';
  if (p === 'spv' || p === 'koordinator') {
    const label = p === 'spv' ? 'SPV' : 'Koordinator';
    const unit = pos || org;
    return unit ? `${label} ${unit}` : label;
  }
  return jab;
}

/** Versi SQL dari gelarTampilan untuk tabel karyawan beralias `k`. Hasil '' kalau tidak ada. */
export function gelarSql(k = 'k') {
  const pangkat = `LOWER(TRIM(COALESCE(${k}.pangkat, '')))`;
  const org = `TRIM(COALESCE(${k}.organisasi, ''))`;
  const pos = `TRIM(COALESCE(${k}.posisi, ''))`;
  const unit = `COALESCE(NULLIF(${pos}, ''), ${org})`;
  return `(CASE
    WHEN ${pangkat} = 'manager' THEN TRIM(CONCAT('Manager ', ${org}))
    WHEN ${pangkat} = 'spv' THEN TRIM(CONCAT('SPV ', ${unit}))
    WHEN ${pangkat} = 'koordinator' THEN TRIM(CONCAT('Koordinator ', ${unit}))
    ELSE TRIM(COALESCE(${k}.jabatan, ''))
  END)`;
}
