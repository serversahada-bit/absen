import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { query } from '@/lib/db';
import { ArrowLeft, ChevronDown, Hourglass, Medal, Users } from 'lucide-react';
import AppShell from '@/components/AppShell';
import BackLink from '@/components/BackLink';
import KaryawanAvatar from '@/components/karyawan/KaryawanAvatar';
import { getTimKeBawah, punyaBawahan, type AnggotaTim } from '@/lib/tim';
import {
  CATATAN_NILAI,
  KOMPONEN,
  KOMPONEN_LABEL,
  bobotDariRow,
  formatAngka,
  formatNilai,
  formatSkor,
  kelasWarna,
  kontribusi,
  parsePengaturan,
  type Bobot,
  type NilaiKomponen,
  type PengaturanBadge,
} from '@/lib/badgeKpi';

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

// Urutan ringkasan badge Tim kalau bulan itu belum punya pengaturan dari HRIS (badge lama dari Excel).
const URUTAN_BADGE_LAMA = ['platinum', 'gold', 'silver', 'bronze', 'di bawah standar'];

const POLA_PERIODE = /^\d{4}-(0[1-9]|1[0-2])$/;
const BELUM_LENGKAP = 'Belum lengkap';
const BELUM_ADA = 'Belum ada badge';

/** Badge satu karyawan di satu bulan. badge null + ada nilai = penilaian belum lengkap. */
interface DataBadge {
  badge: string | null;
  skor: number | null;
  warna: string | null;
  nilai: NilaiKomponen;
  /** Bobot yang dikunci HC untuk karyawan ini di bulan ini (berbeda per Organisasi & Pangkat). */
  bobot: Bobot | null;
}

type BadgeBulan = DataBadge & { periode: string; pengaturan: PengaturanBadge | null };
type AnggotaDenganBadge = AnggotaTim & { data: DataBadge | null };

const angka = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const NILAI_KOSONG: NilaiKomponen = { kinerja: null, marketing: null, perilaku: null };

function nilaiDariRow(r: Record<string, unknown>): NilaiKomponen {
  return { kinerja: angka(r.kinerja), marketing: angka(r.marketing), perilaku: angka(r.perilaku) };
}

/**
 * Nilai badge diinput di HRIS (menu Nilai Badge), yang juga membuat tabel kpi_nilai, kpi_badge_periode,
 * dan kolom kpi_badge.skor/warna serta kpi_nilai.bobot_*. Selama belum ada, halaman ini menampilkan badge saja seperti dulu.
 */
async function adaDataNilai() {
  try {
    const rows = (await query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND (
         (TABLE_NAME = 'kpi_badge' AND COLUMN_NAME = 'warna') OR
         (TABLE_NAME = 'kpi_nilai' AND COLUMN_NAME = 'perilaku') OR
         (TABLE_NAME = 'kpi_nilai' AND COLUMN_NAME = 'bobot_perilaku') OR
         (TABLE_NAME = 'kpi_badge_periode' AND COLUMN_NAME = 'isi'))`
    )) as { c: number }[];
    return Number(rows[0]?.c) === 4;
  } catch {
    return false;
  }
}

async function getPengaturanPeriode(periode: string) {
  const rows = (await query('SELECT isi FROM kpi_badge_periode WHERE periode = ? LIMIT 1', [periode])) as { isi: string }[];
  return parsePengaturan(rows[0]?.isi);
}

/** Semua bulan milik karyawan ini: badge, atau nilai yang belum lengkap. */
async function getBadgeSaya(userId: number, lengkap: boolean): Promise<BadgeBulan[]> {
  if (!lengkap) {
    const rows = (await query('SELECT periode, badge FROM kpi_badge WHERE karyawan_id = ? ORDER BY periode DESC', [userId])) as {
      periode: string;
      badge: string;
    }[];
    return rows.map((r) => ({
      periode: r.periode,
      badge: r.badge,
      skor: null,
      warna: null,
      nilai: NILAI_KOSONG,
      bobot: null,
      pengaturan: null,
    }));
  }
  const rows = (await query(
    `SELECT p.periode, b.badge, b.skor, b.warna, n.kinerja, n.marketing, n.perilaku,
            n.bobot_kinerja, n.bobot_marketing, n.bobot_perilaku, s.isi
     FROM (SELECT periode FROM kpi_badge WHERE karyawan_id = ? UNION SELECT periode FROM kpi_nilai WHERE karyawan_id = ?) p
     LEFT JOIN kpi_badge b ON b.karyawan_id = ? AND b.periode = p.periode
     LEFT JOIN kpi_nilai n ON n.karyawan_id = ? AND n.periode = p.periode
     LEFT JOIN kpi_badge_periode s ON s.periode = p.periode
     ORDER BY p.periode DESC`,
    [userId, userId, userId, userId]
  )) as Record<string, unknown>[];
  return rows.map((r) => ({
    periode: String(r.periode),
    badge: r.badge ? String(r.badge) : null,
    skor: angka(r.skor),
    warna: r.warna ? String(r.warna) : null,
    nilai: nilaiDariRow(r),
    bobot: bobotDariRow(r),
    pengaturan: parsePengaturan(r.isi),
  }));
}

/** Badge seluruh tim ke bawah untuk satu bulan, plus daftar bulan yang punya data. */
async function getBadgeTim(managerId: number, periodeDiminta: string | undefined, lengkap: boolean) {
  const kosong = { tim: [] as AnggotaDenganBadge[], daftarPeriode: [] as string[], periode: '', pengaturan: null as PengaturanBadge | null };
  const tim = await getTimKeBawah(managerId);
  if (tim.length === 0) return kosong;

  const ids = tim.map((a) => a.id);
  // query() memakai prepared statement (execute): array tidak diurai otomatis, jadi placeholder dibuat satu per id.
  const placeholder = ids.map(() => '?').join(', ');
  const periodeRows = (await query(
    lengkap
      ? `SELECT periode FROM kpi_badge WHERE karyawan_id IN (${placeholder})
         UNION SELECT periode FROM kpi_nilai WHERE karyawan_id IN (${placeholder})
         ORDER BY periode DESC`
      : `SELECT DISTINCT periode FROM kpi_badge WHERE karyawan_id IN (${placeholder}) ORDER BY periode DESC`,
    lengkap ? [...ids, ...ids] : ids
  )) as { periode: string }[];
  const daftarPeriode = periodeRows.map((r) => r.periode);

  const periode =
    periodeDiminta && POLA_PERIODE.test(periodeDiminta) && daftarPeriode.includes(periodeDiminta)
      ? periodeDiminta
      : daftarPeriode[0] ?? '';

  const dataById = new Map<number, DataBadge>();
  let pengaturan: PengaturanBadge | null = null;
  if (periode) {
    const badgeRows = (await query(
      `SELECT karyawan_id, badge${lengkap ? ', skor, warna' : ''} FROM kpi_badge WHERE periode = ? AND karyawan_id IN (${placeholder})`,
      [periode, ...ids]
    )) as Record<string, unknown>[];
    for (const r of badgeRows) {
      dataById.set(Number(r.karyawan_id), {
        badge: String(r.badge),
        skor: angka(r.skor),
        warna: r.warna ? String(r.warna) : null,
        nilai: NILAI_KOSONG,
        bobot: null,
      });
    }
    if (lengkap) {
      const nilaiRows = (await query(
        `SELECT karyawan_id, kinerja, marketing, perilaku, bobot_kinerja, bobot_marketing, bobot_perilaku
         FROM kpi_nilai WHERE periode = ? AND karyawan_id IN (${placeholder})`,
        [periode, ...ids]
      )) as Record<string, unknown>[];
      for (const r of nilaiRows) {
        const id = Number(r.karyawan_id);
        const ada = dataById.get(id) ?? { badge: null, skor: null, warna: null, nilai: NILAI_KOSONG, bobot: null };
        dataById.set(id, { ...ada, nilai: nilaiDariRow(r), bobot: bobotDariRow(r) });
      }
      pengaturan = await getPengaturanPeriode(periode);
    }
  }

  return {
    tim: tim.map((a) => ({ ...a, data: dataById.get(a.id) ?? null })),
    daftarPeriode,
    periode,
    pengaturan,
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

/** Ringkasan Badge Tim: urut sesuai pengaturan bulan itu, lalu badge lain, lalu belum lengkap / belum ada. */
function ringkasTim(tim: AnggotaDenganBadge[], pengaturan: PengaturanBadge | null) {
  const urutan = pengaturan ? pengaturan.tingkat.map((t) => t.nama.toLowerCase()) : URUTAN_BADGE_LAMA;
  const warnaTingkat = new Map(pengaturan?.tingkat.map((t) => [t.nama.toLowerCase(), t.warna]) ?? []);
  const map = new Map<string, { nama: string; warna: string | null; jumlah: number; posisi: number }>();
  for (const a of tim) {
    const d = a.data;
    const nama = d?.badge?.trim() || (d && KOMPONEN.some((k) => d.nilai[k] !== null) ? BELUM_LENGKAP : BELUM_ADA);
    const key = nama.toLowerCase();
    const i = urutan.indexOf(key);
    const posisi = nama === BELUM_LENGKAP ? 1000 : nama === BELUM_ADA ? 1001 : i === -1 ? 999 : i;
    const item = map.get(key) ?? { nama, warna: warnaTingkat.get(key) ?? d?.warna ?? null, jumlah: 0, posisi };
    item.jumlah++;
    map.set(key, item);
  }
  return [...map.values()].sort((x, y) => x.posisi - y.posisi || x.nama.localeCompare(y.nama));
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

  let rows: BadgeBulan[] = [];
  let badgeTim: Awaited<ReturnType<typeof getBadgeTim>> = { tim: [], daftarPeriode: [], periode: '', pengaturan: null };
  try {
    const lengkap = await adaDataNilai();
    if (tab === 'saya') {
      rows = await getBadgeSaya(userId, lengkap);
    } else {
      badgeTim = await getBadgeTim(userId, params.periode, lengkap);
    }
  } catch (e) {
    console.error('Gagal membaca report karyawan:', e);
  }

  const ringkasanUrut = ringkasTim(badgeTim.tim, badgeTim.pengaturan);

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
              <Medal className="w-4 h-4" /> Achievement Saya
            </Link>
            <Link href="/report_karyawan?tab=tim" className={tabClass(tab === 'tim')}>
              <Users className="w-4 h-4" /> Achievement Tim
            </Link>
          </div>
        )}

        {tab === 'saya' ? (
          rows.length > 0 ? (
            // Satu kartu per bulan, terbaru paling atas.
            rows.map((row) => <KartuBadge key={row.periode} data={row} />)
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
                {ringkasanUrut.map((r) => (
                  <span
                    key={r.nama}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-bold ${
                      r.nama === BELUM_ADA || r.nama === BELUM_LENGKAP
                        ? 'bg-slate-100 text-slate-500'
                        : `bg-gradient-to-br ${kelasWarna(r.warna, r.nama)} text-white`
                    }`}
                  >
                    {r.nama} <span className="opacity-80">{r.jumlah}</span>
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
                    <BarisAnggota key={a.id} anggota={a} pengaturan={badgeTim.pengaturan} />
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

/** Kartu Badge Saya untuk satu bulan: badge + skor + rincian nilai, atau "Penilaian belum lengkap". */
function KartuBadge({ data }: { data: BadgeBulan }) {
  if (!data.badge) {
    return (
      <div className="w-full bg-white border border-dashed border-slate-200 p-5 rounded-[28px] flex items-center gap-4">
        <div className="bg-slate-100 p-3 rounded-2xl">
          <Hourglass className="h-6 w-6 text-slate-400" strokeWidth={2} />
        </div>
        <div>
          <p className="text-[12px] font-semibold text-slate-400">{labelPeriode(data.periode)}</p>
          <p className="font-black text-[17px] text-slate-700 leading-tight mt-0.5">Penilaian belum lengkap</p>
          <p className="text-[12px] text-slate-400 mt-0.5">Badge tampil setelah HC selesai mengisi semua nilai.</p>
        </div>
      </div>
    );
  }

  // Rincian hanya untuk badge hasil hitungan (skor ada); badge lama dari Excel tidak punya nilai.
  const rincian = data.pengaturan && data.bobot && data.skor !== null;
  return (
    <div
      className={`relative w-full bg-gradient-to-br ${kelasWarna(data.warna, data.badge)} text-white p-6 rounded-[28px] shadow-[0_8px_30px_rgba(0,0,0,0.12)] overflow-hidden`}
    >
      <div className="absolute top-0 right-0 w-32 h-32 bg-white rounded-bl-full opacity-10 pointer-events-none" />
      <div className="relative z-10 flex items-center gap-4">
        <div className="bg-white/20 p-3 rounded-2xl backdrop-blur-md shadow-inner">
          <Medal className="h-7 w-7 text-white" strokeWidth={2} />
        </div>
        <div className="text-left flex-1 min-w-0">
          <p className="text-[12px] font-semibold text-white/80">{labelPeriode(data.periode)}</p>
          <p className="font-black text-[22px] tracking-wide leading-tight mt-0.5">{data.badge}</p>
        </div>
        {data.skor !== null && (
          <div className="text-right">
            <p className="text-[11px] font-semibold text-white/80">Total Nilai Akhir</p>
            <p className="font-black text-[22px] leading-tight tabular-nums">{formatSkor(data.skor)}</p>
          </div>
        )}
      </div>
      {rincian && (
        <div className="relative z-10 mt-4">
          <RincianNilai nilai={data.nilai} maks={data.pengaturan!.maks} bobot={data.bobot!} terang />
        </div>
      )}
    </div>
  );
}

/** Baris Badge Tim: ketuk untuk melihat rincian nilai (tanpa JavaScript, memakai <details>). */
function BarisAnggota({ anggota: a, pengaturan }: { anggota: AnggotaDenganBadge; pengaturan: PengaturanBadge | null }) {
  const d = a.data;
  const belumLengkap = !d?.badge && d && KOMPONEN.some((k) => d.nilai[k] !== null);
  const bisaDibuka = Boolean(d?.badge && d.skor !== null && d.bobot && pengaturan);

  const isi = (
    <>
      <KaryawanAvatar name={a.nama} photoUrl={a.foto ? `/api/uploads/${a.foto}` : undefined} size={40} />
      <div className="min-w-0 flex-1">
        <p className="font-bold text-[14px] text-slate-800 truncate">
          {a.nama}
          {a.nonAktif && (
            <span className="ml-1.5 align-middle text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">Non-Aktif</span>
          )}
        </p>
        <p className="text-[12px] text-slate-400 truncate">{a.gelar || '-'}</p>
      </div>
      <div className="shrink-0 flex flex-col items-end gap-0.5">
        {d?.badge ? (
          <span className={`px-3 py-1.5 rounded-full text-[12px] font-black text-white bg-gradient-to-br ${kelasWarna(d.warna, d.badge)}`}>
            {d.badge}
          </span>
        ) : (
          <span className="px-3 py-1.5 rounded-full text-[11px] font-bold text-slate-400 bg-slate-100">
            {belumLengkap ? BELUM_LENGKAP : 'Belum ada'}
          </span>
        )}
        {d?.skor !== null && d?.skor !== undefined && (
          <span className="text-[11px] font-bold text-slate-400 tabular-nums">Skor {formatSkor(d.skor)}</span>
        )}
      </div>
      {bisaDibuka && <ChevronDown className="w-4 h-4 text-slate-300 shrink-0 transition group-open:rotate-180" />}
    </>
  );

  if (!bisaDibuka) return <div className="flex items-center gap-3 px-4 py-3">{isi}</div>;
  return (
    <details className="group">
      <summary className="flex items-center gap-3 px-4 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">{isi}</summary>
      <div className="mx-4 mb-3">
        <RincianNilai nilai={d!.nilai} maks={pengaturan!.maks} bobot={d!.bobot!} />
      </div>
    </details>
  );
}

/** Rincian per komponen: nilai, bobot milik karyawan itu, dan kontribusinya ke skor. */
function RincianNilai({
  nilai,
  maks: maksSemua,
  bobot: bobotKaryawan,
  terang = false,
}: {
  nilai: NilaiKomponen;
  maks: PengaturanBadge['maks'];
  bobot: Bobot;
  terang?: boolean;
}) {
  const kelasJudul = `text-[10px] font-bold uppercase tracking-wider ${terang ? 'text-white/70' : 'text-slate-400'}`;
  return (
    <>
      <div className={`rounded-2xl divide-y ${terang ? 'bg-white/15 divide-white/15' : 'bg-slate-50 divide-slate-100'}`}>
        <div className="flex items-center gap-3 px-4 py-2">
          <p className={`flex-1 min-w-0 ${kelasJudul}`}>Komponen</p>
          <p className={`w-16 text-right ${kelasJudul}`}>Nilai</p>
          <p className={`w-20 text-right ${kelasJudul}`}>Nilai Akhir</p>
        </div>
        {KOMPONEN.map((k) => {
          const maks = maksSemua[k];
          const bobot = bobotKaryawan[k];
          // Komponen berbobot 0% tidak wajib diisi HC.
          if (bobot === 0 && nilai[k] === null) return null;
          const v = nilai[k] ?? 0;
          return (
            <div key={k} className="flex items-center gap-3 px-4 py-2.5">
              <div className="flex-1 min-w-0">
                <p className={`text-[13px] font-bold ${terang ? 'text-white' : 'text-slate-700'}`}>{KOMPONEN_LABEL[k]}</p>
                <p className={`text-[11px] ${terang ? 'text-white/75' : 'text-slate-400'}`}>Bobot {formatAngka(bobot)}%</p>
              </div>
              <p className={`w-16 text-right text-[13px] font-semibold tabular-nums ${terang ? 'text-white/90' : 'text-slate-500'}`}>
                {formatNilai(v)}
              </p>
              <p className={`w-20 text-right text-[13px] font-black tabular-nums ${terang ? 'text-white' : 'text-slate-800'}`}>
                +{formatSkor(kontribusi(v, maks, bobot))}
              </p>
            </div>
          );
        })}
      </div>
      <p className={`mt-2 px-1 text-[11px] italic ${terang ? 'text-white/75' : 'text-slate-400'}`}>{CATATAN_NILAI}</p>
    </>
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
