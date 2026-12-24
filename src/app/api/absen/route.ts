import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { getSession } from '@/lib/auth';
import { query } from '@/lib/db';
import { nowJakarta, formatJakartaDate, formatJakartaTime, formatJakartaCompact } from '@/lib/time';
import { PERSISTENT_UPLOAD_DIR } from '@/lib/uploadDir';
import { adaPengumumanWajib } from '@/lib/pengumumanWajib';
import { adaPeraturanWajib } from '@/lib/peraturanWajib';
import { cariKantorTerdekat, simpanJarakAbsen } from '@/lib/kantor';
import { getJadwalAbsen, hitungMasuk, hitungPulang, jadwalShiftSiap } from '@/lib/jadwalShift';

const MAX_BYTES = 2 * 1024 * 1024;

function decodeDataUrl(dataUrl: string): { buffer: Buffer; ext: string } | null {
  const match = dataUrl.match(/^data:image\/(webp|jpeg|jpg|png);base64,/i);
  if (!match) return null;

  let type = match[1].toLowerCase();
  if (type === 'jpg') type = 'jpeg';
  const ext = type === 'jpeg' ? 'jpg' : type;

  const base64Data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const buffer = Buffer.from(base64Data, 'base64');
  return { buffer, ext };
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ success: false, error: 'Sesi tidak valid, silakan login ulang.' }, { status: 401 });
  }

  try {
    // Pengumuman Penting dari HC wajib dibaca dulu (popup di dashboard) sebelum bisa absen.
    if (await adaPengumumanWajib(session.user_id)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PENGUMUMAN_WAJIB',
          error: 'Ada pengumuman penting yang wajib kamu baca dulu. Kamu akan diarahkan ke Dashboard untuk membacanya.',
        },
        { status: 403 }
      );
    }

    // Dokumen Peraturan Perusahaan yang baru terbit (batch jam 15:00) juga wajib dibaca dulu.
    if (await adaPeraturanWajib(session.user_id)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PERATURAN_WAJIB',
          error: 'Ada dokumen baru di Peraturan Perusahaan yang wajib kamu baca dulu. Kamu akan diarahkan ke Dashboard untuk membacanya.',
        },
        { status: 403 }
      );
    }

    return await handleSubmit(request, session.user_id);
  } catch (error: any) {
    console.error('[Absen] Gagal memproses absen:', error);
    return NextResponse.json(
      { success: false, error: 'Terjadi kesalahan di server. Silakan coba lagi.' },
      { status: 500 }
    );
  }
}

async function handleSubmit(request: Request, userId: number) {
  const body = await request.json().catch(() => ({}));

  const tipe: 'masuk' | 'pulang' = body.tipe === 'pulang' ? 'pulang' : 'masuk';
  const fotoDataUrl = String(body.foto || '');
  const lokasi = String(body.lokasi || '').trim();

  if (!fotoDataUrl || fotoDataUrl.length < 50) {
    return NextResponse.json({ success: false, error: 'Foto kosong / tidak terkirim.' }, { status: 400 });
  }

  const decoded = decodeDataUrl(fotoDataUrl);
  if (!decoded) {
    return NextResponse.json({ success: false, error: 'Format foto tidak valid.' }, { status: 400 });
  }
  if (decoded.buffer.length > MAX_BYTES) {
    return NextResponse.json(
      { success: false, error: 'Ukuran foto terlalu besar. Coba ulang (izin kamera/lokasi) atau buka lewat Safari/Chrome.' },
      { status: 400 }
    );
  }

  const uploadDir = path.join(PERSISTENT_UPLOAD_DIR, 'presensi');
  await fs.mkdir(uploadDir, { recursive: true });

  const nowWib = nowJakarta();
  const rand = crypto.randomBytes(4).toString('hex');
  const timestamp = formatJakartaCompact(nowWib);
  const filename = `absen_${userId}_${timestamp}_${rand}.${decoded.ext}`;
  const fileAbs = path.join(uploadDir, filename);
  const fileRel = `uploads/presensi/${filename}`;

  await fs.writeFile(fileAbs, decoded.buffer);
  const cleanupFile = () => fs.unlink(fileAbs).catch(() => {});

  const tanggal = formatJakartaDate(nowWib);
  const jamNow = formatJakartaTime(nowWib);

  // Kolom jadwal di presensi ada setelah migrasi Jadwal Shift (migrations/2026-12-11_jadwal_shift.sql).
  const siap = await jadwalShiftSiap();
  const presRows: any = await query(
    `SELECT jam_masuk, jam_pulang${siap ? ', jadwal_pulang, nama_shift' : ''} FROM presensi WHERE karyawan_id = ? AND tanggal = ? LIMIT 1`,
    [userId, tanggal]
  );
  const pres = presRows?.[0];

  if (tipe === 'masuk') {
    if (pres?.jam_masuk) {
      await cleanupFile();
      return NextResponse.json({ success: false, error: 'Anda sudah absen masuk hari ini.' }, { status: 400 });
    }

    // Jadwal hari ini (shift khusus tanggal ini / Shift Utama). Libur tetap boleh absen = hadir biasa.
    const jadwal = await getJadwalAbsen(userId, tanggal);
    const { status: statusMasuk, menitTerlambat } = hitungMasuk(jadwal.masuk, jamNow);

    if (siap) {
      // Jadwal disimpan (snapshot) supaya status tetap konsisten walau jadwal shift diubah belakangan;
      // kalau HC mengubah jadwal tanggal itu, HRIS menghitung ulang presensi ini.
      await query(
        `INSERT INTO presensi (karyawan_id, tanggal, jam_masuk, lokasi_masuk, foto_masuk, status,
                               jadwal_masuk, jadwal_pulang, nama_shift, menit_terlambat)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           jam_masuk = IF(jam_masuk IS NULL OR jam_masuk = '00:00:00', VALUES(jam_masuk), jam_masuk),
           lokasi_masuk = IF(lokasi_masuk IS NULL OR lokasi_masuk = '', VALUES(lokasi_masuk), lokasi_masuk),
           foto_masuk = IF(foto_masuk IS NULL OR foto_masuk = '', VALUES(foto_masuk), foto_masuk),
           status = VALUES(status),
           jadwal_masuk = VALUES(jadwal_masuk),
           jadwal_pulang = VALUES(jadwal_pulang),
           nama_shift = VALUES(nama_shift),
           menit_terlambat = VALUES(menit_terlambat)`,
        [userId, tanggal, jamNow, lokasi, fileRel, statusMasuk, jadwal.masuk, jadwal.pulang, jadwal.nama, menitTerlambat]
      );
    } else {
      await query(
        `INSERT INTO presensi (karyawan_id, tanggal, jam_masuk, lokasi_masuk, foto_masuk, status)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           jam_masuk = IF(jam_masuk IS NULL OR jam_masuk = '00:00:00', VALUES(jam_masuk), jam_masuk),
           lokasi_masuk = IF(lokasi_masuk IS NULL OR lokasi_masuk = '', VALUES(lokasi_masuk), lokasi_masuk),
           foto_masuk = IF(foto_masuk IS NULL OR foto_masuk = '', VALUES(foto_masuk), foto_masuk),
           status = VALUES(status)`,
        [userId, tanggal, jamNow, lokasi, fileRel, statusMasuk]
      );
    }
    await simpanJarakAbsen(userId, tanggal, 'masuk', await cariKantorTerdekat(lokasi));

    return NextResponse.json({
      success: true,
      title: 'Absen masuk berhasil',
      desc: 'Data absensi kamu sudah tersimpan.',
      status: statusMasuk === 'Terlambat' ? 'telat' : 'sukses',
      foto: fileRel,
    });
  }

  if (!pres?.jam_masuk) {
    await cleanupFile();
    return NextResponse.json({ success: false, error: 'Anda belum absen masuk hari ini.' }, { status: 400 });
  }
  if (pres.jam_pulang) {
    await cleanupFile();
    return NextResponse.json({ success: false, error: 'Anda sudah absen pulang hari ini.' }, { status: 400 });
  }

  let menitPulangCepat: number | null = null;
  if (siap) {
    // Jam pulang dari jadwal yang tersimpan saat absen masuk; data lama (sebelum fitur) pakai jadwal saat ini.
    const jadwalPulang = pres.nama_shift ? pres.jadwal_pulang : (await getJadwalAbsen(userId, tanggal)).pulang;
    const hasil = hitungPulang(jadwalPulang, jamNow);
    menitPulangCepat = hasil.statusPulang ? hasil.menitPulangCepat : null;
    await query(
      `UPDATE presensi SET jam_pulang = ?, lokasi_pulang = ?, foto_pulang = ?, status_pulang = ?, menit_pulang_cepat = ?
        WHERE karyawan_id = ? AND tanggal = ?`,
      [jamNow, lokasi, fileRel, hasil.statusPulang, hasil.menitPulangCepat, userId, tanggal]
    );
  } else {
    await query(
      'UPDATE presensi SET jam_pulang = ?, lokasi_pulang = ?, foto_pulang = ? WHERE karyawan_id = ? AND tanggal = ?',
      [jamNow, lokasi, fileRel, userId, tanggal]
    );
  }
  await simpanJarakAbsen(userId, tanggal, 'pulang', await cariKantorTerdekat(lokasi));

  return NextResponse.json({
    success: true,
    title: 'Absen pulang berhasil',
    desc: menitPulangCepat
      ? `Data absensi kamu sudah tersimpan. Tercatat pulang ${menitPulangCepat} menit lebih awal dari jadwal shift.`
      : 'Data absensi kamu sudah tersimpan.',
    status: 'sukses',
    foto: fileRel,
  });
}
