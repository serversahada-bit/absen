import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import LoginForm from '@/components/LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const session = await getSession();
  if (session) {
    redirect('/dashboard');
  }

  // Cookie sesi masih ada tapi tidak berlaku lagi (mis. logout paksa Sabtu 10:00 WIB).
  // Logout manual menghapus cookie ini, jadi pesan tidak muncul setelah logout biasa.
  const sesiBerakhir = (await cookies()).has('session_token');

  return <LoginForm sesiBerakhir={sesiBerakhir} />;
}
