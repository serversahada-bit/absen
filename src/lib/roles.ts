// Pangkat = tingkatan karyawan, diisi HC di HRIS (daftar dikunci). Aturan yang sama ada di dashboard-hris/src/lib/pangkat.ts.
const PANGKAT_LIST = ['staff', 'koordinator', 'spv', 'manager'];
const PANGKAT_APPROVER = ['spv', 'manager'];

/**
 * Boleh approve izin/lembur anggota timnya.
 * - Pangkat sudah diisi (salah satu dari daftar): hanya SPV & Manager.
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
