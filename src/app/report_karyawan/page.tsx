import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { query } from '@/lib/db';
import { ArrowLeft, Medal } from 'lucide-react';
import AppShell from '@/components/AppShell';
import BackLink from '@/components/BackLink';

export const dynamic = 'force-dynamic';

const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

// periode disimpan "YYYY-MM" -> "November 2026"
function labelPeriode(periode: string) {
  const [tahun, bulan] = periode.split('-');
  const nama = NAMA_BULAN[Number(bulan) - 1];
  return nama ? `${nama} ${tahun}` : periode;
}

// Warna kartu per tingkat badge; teks badge tetap ditampilkan persis seperti dari HC.
const GAYA_BADGE: Record<string, string> = {
  platinum: 'from-violet-600 to-indigo-600',
  gold: 'from-amber-400 to-yellow-500',
  silver: 'from-slate-400 to-slate-500',
  bronze: 'from-orange-500 to-amber-700',
  'di bawah standar': 'from-rose-500 to-rose-600',
};
const GAYA_DEFAULT = 'from-slate-600 to-slate-700';

function gayaBadge(badge: string) {
  return GAYA_BADGE[badge.trim().toLowerCase()] ?? GAYA_DEFAULT;
}

interface BadgeRow {
  periode: string;
  badge: string;
}

export default async function ReportKaryawanPage() {
  const session = await getSession();

  if (!session) {
    redirect('/');
  }

  // Hanya badge milik user yang login: id selalu dari sesi, tidak pernah dari URL.
  let rows: BadgeRow[] = [];
  try {
    rows = (await query(
      `SELECT periode, badge
       FROM kpi_badge
       WHERE karyawan_id = ?
       ORDER BY periode DESC`,
      [session.user_id]
    )) as BadgeRow[];
  } catch (e) {
    console.error('Gagal membaca report karyawan:', e);
  }

  return (
    <AppShell maxWidth="lg:max-w-2xl">
    <div className="text-slate-900 font-sans selection:bg-indigo-200">

      {/* HEADER */}
      <div className="bg-white/80 backdrop-blur-xl px-5 py-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] flex items-center gap-4 sticky top-0 z-40 border-b border-slate-100">
        <BackLink>
          <Link
            href="/dashboard"
            className="p-2 bg-slate-50 rounded-full hover:bg-slate-100 transition active:scale-95 text-slate-500 border border-slate-100"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
        </BackLink>
        <h1 className="font-black text-[17px] text-slate-900 tracking-tight">Report Karyawan</h1>
      </div>

      <div className="max-w-md mx-auto p-5 space-y-5">

        {rows.length > 0 ? (
          // Satu kartu per bulan, terbaru paling atas.
          rows.map((row) => (
            <div
              key={row.periode}
              className={`relative w-full bg-gradient-to-br ${gayaBadge(row.badge)} text-white p-6 rounded-[28px] shadow-[0_8px_30px_rgba(0,0,0,0.12)] overflow-hidden`}
            >
              <div className="absolute top-0 right-0 w-32 h-32 bg-white rounded-bl-full opacity-10 pointer-events-none" />
              <div className="relative z-10 flex items-center gap-4">
                <div className="bg-white/20 p-3 rounded-2xl backdrop-blur-md shadow-inner">
                  <Medal className="h-7 w-7 text-white" strokeWidth={2} />
                </div>
                <div className="text-left">
                  <p className="text-[12px] font-semibold text-white/80">{labelPeriode(row.periode)}</p>
                  <p className="font-black text-[22px] tracking-wide leading-tight mt-0.5">{row.badge}</p>
                </div>
              </div>
            </div>
          ))
        ) : (
          <div className="bg-white rounded-[24px] border border-slate-100 p-8 text-center">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 flex items-center justify-center mb-3">
              <Medal className="w-7 h-7 text-amber-500" strokeWidth={1.8} />
            </div>
            <p className="font-bold text-slate-700 text-[15px]">Belum ada data badge</p>
            <p className="text-[12px] text-slate-400 mt-1">Badge KPI bulanan akan tampil di sini setelah diterbitkan HC.</p>
          </div>
        )}

      </div>
    </div>
    </AppShell>
  );
}
