import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';

export async function GET() {
  const session = await getSession();
  // serverTime dipakai SessionWatcher agar hitung mundur logout Sabtu memakai jam server, bukan jam HP.
  const serverTime = Date.now();
  if (!session) {
    return NextResponse.json({ authenticated: false, serverTime }, { status: 401 });
  }
  return NextResponse.json({ authenticated: true, user: session, serverTime });
}
