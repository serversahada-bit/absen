import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { query } from '@/lib/db';
import { ArrowLeft, Medal, Users } from 'lucide-react';
import AppShell from '@/components/AppShell';
import BackLink from '@/components/BackLink';
import KaryawanAvatar from '@/components/karyawan/KaryawanAvatar';
import { getTimKeBawah, punyaBawahan, type AnggotaTim } from '@/lib/tim';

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

// Urutan ringkasan badge Tim; badge lain dari Excel tetap ditampilkan setelahnya.
const URUTAN_BADGE = ['platinum', 'gold', 'silver', 'bronze', 'di bawah standar'];

function urutanBadge(badge: string) {
  const i = URUTAN_BADGE.indexOf(badge.trim().toLowerCase());
  return i === -1 ? URUTAN_BADGE.length : i;
}

const POLA_PERIODE = /^\d{4}-(0[1-9]|1[0-2])$/;

interface BadgeRow {
  periode: string;
  badge: string;
}

type AnggotaDenganBadge = AnggotaTim & { badge: string | null };

/** Badge seluruh tim ke bawah untuk satu bulan, plus daftar bulan yang punya data. */
async function getBadgeTim(managerId: number, periodeDiminta: string | undefined) {
  const tim = await getTimKeBawah(managerId);
  if (tim.length === 0) return { tim: [] as AnggotaDenganBadge[], daftarPeriode: [] as string[], periode: '' };

  const ids = tim.map((a) => a.id);
  // query() memakai prepared statement (execute): array tidak diurai otomatis, jadi placeholder dibuat satu per id.
  const placeholder = ids.map(() => '?').join(', ');
  const periodeRows = (await query(
    `SELECT DISTINCT periode FROM kpi_badge WHERE karyawan_id IN (${placeholder}) ORDER BY periode DESC`,
    ids
  )) as { periode: string }[];
  const daftarPeriode = periodeRows.map((r) => r.periode);

  const periode =
    periodeDiminta && POLA_PERIODE.test(periodeDiminta) && daftarPeriode.includes(periodeDiminta)
      ? periodeDiminta
      : daftarPeriode[0] ?? '';

  const badgeById = new Map<number, string>();
  if (periode) {
    const rows = (await query(
      `SELECT karyawan_id, badge FROM kpi_badge WHERE periode = ? AND karyawan_id IN (${placeholder})`,
      [periode, ...ids]
    )) as { karyawan_id: number; badge: string }[];
    for (const r of rows) badgeById.set(Number(r.karyawan_id), r.badge);
  }

  return {
    tim: tim.map((a) => ({ ...a, badge: badgeById.get(a.id) ?? null })),
    daftarPeriode,
    periode,
  };
}

/** Kelompok per atasan langsung: bawahan langsung dulu, lalu tim di bawahnya sesuai tingkat. */
function kelompokkan(tim: AnggotaDenganBadge[], managerId: number) {
  const grup = new Map<number, { atasanId: number; atasanNama: string; tingkat: number; anggota: AnggotaDenganBadge[] }>();
  for (const a of tim) {
    const g = grup.get(a.atasanId) ?? { atasanId: a.atasanId, atasanNama: a.atasanNama, tingkat: a.tingkat, anggota: [] };
    g.anggota.push(a);
    grup.set(a.atasanId, g);
  }
  for (const g of grup.values()) g.anggota.sort((x, y) => x.nama.localeCompare(y.nama, 'id'));
  return [...grup.values()].sort((x, y) => {
    if (x.atasanId === managerId) return -1;
    if (y.atasanId === managerId) return 1;
    return x.tingkat - y.tingkat || x.atasanNama.localeCompare(y.atasanNama, 'id');
  });
}

export default async function ReportKaryawanPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; periode?: string }>;
}) {
  const session = await getSession();

  if (!session) {
    redirect('/');
  }

  const params = await searchParams;
  const userId = session.user_id;

  // Id selalu dari sesi, tidak pernah dari URL: badge sendiri + (kalau punya bawahan) badge seluruh tim ke bawah.
  let adaTim = false;
  try {
    adaTim = await punyaBawahan(userId);
  } catch (e) {
    console.error('Gagal cek bawahan:', e);
  }
  const tab = adaTim && params.tab === 'tim' ? 'tim' : 'saya';

  let rows: BadgeRow[] = [];
  let badgeTim: Awaited<ReturnType<typeof getBadgeTim>> = { tim: [], daftarPeriode: [], periode: '' };
  try {
    if (tab === 'saya') {
      rows = (await query(
        `SELECT periode, badge
         FROM kpi_badge
         WHERE karyawan_id = ?
         ORDER BY periode DESC`,
        [userId]
      )) as BadgeRow[];
    } else {
      badgeTim = await getBadgeTim(userId, params.periode);
    }
  } catch (e) {
    console.error('Gagal membaca report karyawan:', e);
  }

  const ringkasan = new Map<string, number>();
  for (const a of badgeTim.tim) {
    const key = a.badge?.trim() || 'Belum ada badge';
    ringkasan.set(key, (ringkasan.get(key) ?? 0) + 1);
  }
  const ringkasanUrut = [...ringkasan.entries()].sort((x, y) => {
    if (x[0] === 'Belum ada badge') return 1;
    if (y[0] === 'Belum ada badge') return -1;
    return urutanBadge(x[0]) - urutanBadge(y[0]) || x[0].localeCompare(y[0]);
  });

  const tabClass = (aktif: boolean) =>
    `flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-[13px] font-bold transition ${
      aktif ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
    }`;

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

        {adaTim && (
          <div className="flex gap-1 p-1 bg-slate-100 rounded-2xl">
            <Link href="/report_karyawan" className={tabClass(tab === 'saya')}>
              <Medal className="w-4 h-4" /> Badge Saya
            </Link>
            <Link href="/report_karyawan?tab=tim" className={tabClass(tab === 'tim')}>
              <Users className="w-4 h-4" /> Badge Tim
            </Link>
          </div>
        )}

        {tab === 'saya' ? (
          rows.length > 0 ? (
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
            <KosongBadge judul="Belum ada data badge" teks="Badge KPI bulanan akan tampil di sini setelah diterbitkan HC." />
          )
        ) : badgeTim.tim.length === 0 ? (
          <KosongBadge judul="Belum ada anggota tim" teks="Struktur tim diatur HC di menu Struktur & Approval." />
        ) : !badgeTim.periode ? (
          <KosongBadge judul="Belum ada data badge tim" teks="Badge KPI bulanan tim akan tampil di sini setelah diterbitkan HC." />
        ) : (
          <>
            {/* Pilih bulan */}
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {badgeTim.daftarPeriode.map((p) => (
                <Link
                  key={p}
                  href={`/report_karyawan?tab=tim&periode=${p}`}
                  className={`shrink-0 px-3.5 py-2 rounded-full text-[12px] font-bold border transition ${
                    p === badgeTim.periode
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {labelPeriode(p)}
                </Link>
              ))}
            </div>

            {/* Ringkasan */}
            <div className="bg-white rounded-[24px] border border-slate-100 p-4">
              <p className="text-[12px] font-semibold text-slate-400">
                {labelPeriode(badgeTim.periode)} &bull; {badgeTim.tim.length} anggota tim
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                {ringkasanUrut.map(([badge, jumlah]) => (
                  <span
                    key={badge}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-bold ${
                      badge === 'Belum ada badge'
                        ? 'bg-slate-100 text-slate-500'
                        : `bg-gradient-to-br ${gayaBadge(badge)} text-white`
                    }`}
                  >
                    {badge} <span className="opacity-80">{jumlah}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Per atasan langsung */}
            {kelompokkan(badgeTim.tim, userId).map((g) => (
              <div key={g.atasanId} className="space-y-2">
                <p className="text-[12px] font-bold text-slate-500 px-1">
                  {g.atasanId === userId ? 'Bawahan langsung' : `Tim ${g.atasanNama || '-'}`}
                </p>
                <div className="bg-white rounded-[24px] border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                  {g.anggota.map((a) => (
                    <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                      <KaryawanAvatar name={a.nama} photoUrl={a.foto ? `/api/uploads/${a.foto}` : undefined} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-[14px] text-slate-800 truncate">
                          {a.nama}
                          {a.nonAktif && (
                            <span className="ml-1.5 align-middle text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                              Non-Aktif
                            </span>
                          )}
                        </p>
                        <p className="text-[12px] text-slate-400 truncate">{a.gelar || '-'}</p>
                      </div>
                      {a.badge ? (
                        <span
                          className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-black text-white bg-gradient-to-br ${gayaBadge(a.badge)}`}
                        >
                          {a.badge}
                        </span>
                      ) : (
                        <span className="shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold text-slate-400 bg-slate-100">
                          Belum ada
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}

      </div>
    </div>
    </AppShell>
  );
}

function KosongBadge({ judul, teks }: { judul: string; teks: string }) {
  return (
    <div className="bg-white rounded-[24px] border border-slate-100 p-8 text-center">
      <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 flex items-center justify-center mb-3">
        <Medal className="w-7 h-7 text-amber-500" strokeWidth={1.8} />
      </div>
      <p className="font-bold text-slate-700 text-[15px]">{judul}</p>
      <p className="text-[12px] text-slate-400 mt-1">{teks}</p>
    </div>
  );
}
