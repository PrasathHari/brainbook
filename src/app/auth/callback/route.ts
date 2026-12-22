import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { db } from '@/db';
import { users } from '@/db/schema';
import { seedUserDefaultCategories } from '@/db/seed';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = searchParams.get('next') ?? '/';

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data.user) {
      try {
        // Upsert user into database
        await db
          .insert(users)
          .values({
            id: data.user.id,
            email: data.user.email!,
            displayName:
              data.user.user_metadata?.full_name ||
              data.user.user_metadata?.name ||
              data.user.email?.split('@')[0],
          })
          .onConflictDoNothing();

        // Seed default categories if this is a first-time user
        await seedUserDefaultCategories(data.user.id);
      } catch (dbErr) {
        console.error('Failed to sync user with DB:', dbErr);
      }

      const forwardedHost = request.headers.get('x-forwarded-host');
      const forwardedProto =
        request.headers.get('x-forwarded-proto') ||
        new URL(request.url).protocol.replace(':', '');
      const isLocalEnv = process.env.NODE_ENV === 'development';
      if (isLocalEnv) {
        return NextResponse.redirect(`${origin}${next}`);
      } else if (forwardedHost) {
        return NextResponse.redirect(`${forwardedProto}://${forwardedHost}${next}`);
      } else {
        return NextResponse.redirect(`${origin}${next}`);
      }
    }
  }

  // Return to login with error if auth failed
  return NextResponse.redirect(`${origin}/login?error=auth_failed`);
}

