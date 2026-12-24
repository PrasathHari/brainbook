import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  console.log(process.env.NEXT_PUBLIC_SUPABASE_URL, typeof process.env.DATABASE_URL)
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    publishableKey
  );
}
