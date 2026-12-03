import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, FileText, Library, Plus } from 'lucide-react';
import { getSession } from '@/lib/auth';
import { query } from '@/lib/db';
import { sasaranSql } from '@/lib/sasaran';
import { formatInstantJakartaDb } from '@/lib/time';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';
import AppShell from '@/components/AppShell';
import BackLink from '@/components/BackLink';
import PeraturanList, { PeraturanDoc } from './PeraturanList';
import RiwayatPengajuan, { RiwayatPengajuanRow } from './RiwayatPengajuan';

export const dynamic = 'force-dynamic';

// PDF peraturan disimpan di storage persisten (LEGACY_UPLOAD_DIR/peraturan),
// dilayani lewat /api/uploads supaya tidak tergantung symlink manual di public/uploads.
const PDF_BASE_URL = '/api/uploads/peraturan/';

function formatDate(value: any) {
  return value ? format(new Date(value), 'dd MMM yyyy HH:mm', { locale: id }) : '';
}

export default async function PeraturanPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tab?: string }>;
}) {
  const session = await getSession();
  if (!session) {
    redirect('/');
  }

  const userId = session.user_id;
  const params = await searchParams;
  const q = (params.q || '').trim();
  const tab = params.tab === 'riwayat' ? 'riwayat' : 'dokumen';

  const meRows: any = await query('SELECT nama, organisasi FROM karyawan WHERE id = ? LIMIT 1', [userId]);
  const me = meRows?.[0] || {};

  // Search judul / nama file dilakukan live di sisi client (PeraturanList).
  const where = "WHERE p.file IS NOT NULL AND p.file <> ''";

  let rows: any;
  try {
    // Dokumen baru dari HC baru tampil setelah terbit (batch jam 15:00 WIB); terbit_at NULL = dokumen lama.
    rows = await query(
      `SELECT p.id, p.judul, p.file, p.uploaded_at, k.nama AS pengaju_nama, k.organisasi AS pengaju_divisi
       FROM peraturan_perusahaan p
       JOIN karyawan me ON me.id = ?
       LEFT JOIN pengajuan_peraturan pp ON pp.peraturan_id = p.id
       LEFT JOIN karyawan k ON k.id = pp.karyawan_id
       ${where} AND (p.terbit_at IS NULL OR p.terbit_at <= ?) AND ${await sasaranSql('peraturan', 'p', 'me')}
       ORDER BY p.uploaded_at DESC, p.id DESC`,
      [userId, formatInstantJakartaDb()]
    );
  } catch (e) {
    // Tabel pengajuan_peraturan / kolom terbit_at belum dibuat (dibuat otomatis saat halaman
    // Peraturan Perusahaan di dashboard-hris dibuka): tampilkan daftar tanpa info pengaju. Tanpa
    // kolom terbit_at belum ada dokumen terjadwal, jadi aman tanpa filter terbit.
    console.error('Gagal membaca pengaju peraturan, fallback tanpa info pengaju:', e);
    rows = await query(
      `SELECT p.id, p.judul, p.file, p.uploaded_at
       FROM peraturan_perusahaan p
       ${where}
       ORDER BY p.uploaded_at DESC, p.id DESC`
    );
  }

  const docs: PeraturanDoc[] = (rows || [])
    .filter((r: any) => /\.pdf$/i.test(String(r.file || '')))
    .map((r: any) => {
      const fileBase = String(r.file).split('/').pop() as string;
      return {
        id: Number(r.id) || 0,
        judul: r.judul || fileBase,
        file: fileBase,
        url: PDF_BASE_URL + encodeURIComponent(fileBase),
        date: formatDate(r.uploaded_at),
        pengaju: r.pengaju_nama ? (r.pengaju_divisi ? `${r.pengaju_nama} - ${r.pengaju_divisi}` : r.pengaju_nama) : null,
      };
    });

  let riwayat: RiwayatPengajuanRow[] = [];
  if (tab === 'riwayat') {
    try {
      const riwayatRows: any = await query(
        `SELECT id, judul, file, catatan, status, catatan_admin, created_at
         FROM pengajuan_peraturan
         WHERE karyawan_id = ?
         ORDER BY created_at DESC, id DESC`,
        [userId]
      );
      riwayat = (riwayatRows || []).map((r: any) => ({
        id: Number(r.id) || 0,
        judul: r.judul || '-',
        url: r.file ? PDF_BASE_URL + encodeURIComponent(String(r.file)) : '',
        catatan: r.catatan || null,
        status: r.status || 'Pending',
        catatan_admin: r.catatan_admin || null,
        date: formatDate(r.created_at),
      }));
    } catch (e) {
      console.error('Gagal membaca riwayat pengajuan peraturan:', e);
    }
  }

  const tabClass = (active: boolean) =>
    `flex items-center justify-center gap-2 py-3 rounded-2xl border-2 font-black text-[13px] tracking-tight transition-all active:scale-95 ${
      active
        ? 'border-violet-500 bg-violet-50 text-violet-600 shadow-md'
        : 'border-transparent bg-white text-slate-400 hover:bg-slate-50 shadow-[0_4px_20px_rgb(0,0,0,0.03)]'
    }`;

  return (
    <AppShell maxWidth="lg:max-w-2xl">
      <div className="text-slate-900 font-sans selection:bg-violet-200">
        {/* HEADER */}
        <div className="bg-white/80 backdrop-blur-xl px-5 py-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] flex items-center gap-3 sticky top-0 z-40 border-b border-slate-100">
          <BackLink>
            <Link
              href="/dashboard"
              className="p-2 bg-slate-50 rounded-full hover:bg-slate-100 transition active:scale-95 text-slate-500 border border-slate-100"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
          </BackLink>
          <div>
            <h1 className="font-black text-[17px] text-slate-900 tracking-tight leading-none">Peraturan Perusahaan</h1>
            <p className="text-[11px] font-semibold text-slate-400 mt-1">
              {me.nama || 'Karyawan'} &bull; {me.organisasi || '-'}
            </p>
          </div>
        </div>

        <div className="max-w-md mx-auto p-5 space-y-4">
          {/* AJUKAN DOKUMEN */}
          <Link href="/pengajuan_peraturan" className="block relative w-full bg-violet-600 text-white p-5 rounded-[28px] shadow-[0_8px_30px_rgba(124,58,237,0.3)] hover:bg-violet-700 transition-all transform hover:-translate-y-1 active:scale-[0.98] active:translate-y-0 overflow-hidden group">
            <div className="absolute top-0 right-0 w-32 h-32 bg-white rounded-bl-full opacity-10 transition-transform group-hover:scale-110 pointer-events-none" />
            <div className="flex items-center gap-4 relative z-10">
              <div className="bg-white/20 p-3 rounded-2xl backdrop-blur-md shadow-inner">
                <Plus className="h-6 w-6 text-white" strokeWidth={2.5} />
              </div>
              <div className="text-left">
                <p className="font-black text-[15px] tracking-wide">Ajukan Dokumen</p>
                <p className="text-[12px] font-semibold text-violet-200 mt-0.5">SOP atau dokumen lain, tampil setelah disetujui HC</p>
              </div>
            </div>
          </Link>

          {/* TABS */}
          <div className="grid grid-cols-2 gap-3">
            <Link href="/peraturan" className={tabClass(tab === 'dokumen')}>
              <Library className="w-4 h-4" /> Dokumen
            </Link>
            <Link href="/peraturan?tab=riwayat" className={tabClass(tab === 'riwayat')}>
              <FileText className="w-4 h-4" /> Riwayat Saya
            </Link>
          </div>

          {tab === 'dokumen' ? (
            <>
              <PeraturanList docs={docs} initialKeyword={q} />
            </>
          ) : (
            <RiwayatPengajuan rows={riwayat} />
          )}
        </div>
      </div>
    </AppShell>
  );
}
