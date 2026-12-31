import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { getAuthenticatedUser } from '@/lib/supabase/offline-auth';
import {
  getArchivedNotes,
  getActiveCount,
  type NoteWithCategory,
} from '@/actions/notes';
import { getCategories } from '@/actions/categories';
import { getLabels } from '@/actions/labels';
import { type Category, type Label } from '@/db/schema';
import { ArchiveFeed } from '@/components/ArchiveFeed';
import { AppHeader } from '@/components/AppHeader';

export const dynamic = 'force-dynamic';

export default async function ArchivePage() {
  const [supabase, cookieStore] = await Promise.all([
    createClient(),
    cookies(),
  ]);
  const { user, offlineSession } = await getAuthenticatedUser(
    supabase,
    cookieStore.getAll()
  );

  if (!user) {
    redirect('/login');
  }

  let archivedNotes: NoteWithCategory[] = [];
  let categories: Category[] = [];
  let userLabels: Label[] = [];
  let activeCount = 0;

  if (!offlineSession) {
    try {
      [archivedNotes, categories, userLabels, activeCount] = await Promise.all([
        getArchivedNotes(),
        getCategories(),
        getLabels(),
        getActiveCount(),
      ]);
    } catch (err) {
      console.error('Error fetching archived notes:', err);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 transition-colors">
      <AppHeader
        userEmail={user.email}
        userName={
          user.user_metadata?.full_name ||
          user.user_metadata?.name ||
          user.email?.split('@')[0]
        }
        archivedCount={archivedNotes.length}
        currentView="archive"
      />

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6">
        <ArchiveFeed
          initialNotes={archivedNotes}
          categories={categories}
          initialLabels={userLabels}
          initialActiveCount={activeCount}
        />
      </main>
    </div>
  );
}
