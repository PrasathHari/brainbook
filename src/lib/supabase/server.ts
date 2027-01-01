import { cache } from 'react';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getAuthenticatedUser } from './offline-auth';

export const createClient = cache(async () => {
  const cookieStore = await cookies();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    publishableKey,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Can be ignored if called from a Server Component.
          }
        },
      },
    }
  );
});

/** Request-scoped cached auth check (with offline cookie fallback) for Server Components */
export const getCachedAuthenticatedUser = cache(async () => {
  const [supabase, cookieStore] = await Promise.all([
    createClient(),
    cookies(),
  ]);
  return getAuthenticatedUser(supabase, cookieStore.getAll());
});

/** Request-scoped cached strict auth check for Server Actions called during the same render */
export const getCachedServerUser = cache(async () => {
  const { user, offlineSession } = await getCachedAuthenticatedUser();
  if (offlineSession) {
    throw new Error('OFFLINE_NETWORK_UNAVAILABLE');
  }
  if (!user) {
    throw new Error('Unauthorized');
  }
  return user;
});
