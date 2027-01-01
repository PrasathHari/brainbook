import { redirect } from 'next/navigation';
import { getCachedAuthenticatedUser } from '@/lib/supabase/server';
import { isConnectivityFailure } from '@/lib/supabase/offline-auth';
import { getNotes, getArchivedCount, type NoteWithCategory } from '@/actions/notes';
import { getCategories } from '@/actions/categories';
import { getLabels } from '@/actions/labels';
import { type Category, type Label } from '@/db/schema';
import { NotesFeed } from '@/components/NotesFeed';
import { AppHeader } from '@/components/AppHeader';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const { user, offlineSession } = await getCachedAuthenticatedUser();

  if (!user) {
    redirect('/login');
  }

  // Fetch active notes, archived count, categories, and labels on server
  let notes: NoteWithCategory[] = [];
  let categories: Category[] = [];
  let userLabels: Label[] = [];
  let archivedCount = 0;
  let offlineFallback = offlineSession;

  if (!offlineSession) {
    try {
      [notes, categories, userLabels, archivedCount] = await Promise.all([
        getNotes(),
        getCategories(),
        getLabels(),
        getArchivedCount(),
      ]);
    } catch (err) {
      const cause =
        err && typeof err === 'object' && 'cause' in err
          ? (err as {
              cause?: { name?: string; code?: string; message?: string };
            }).cause
          : undefined;
      console.error('Error fetching initial data:', {
        message: err instanceof Error ? err.message : String(err),
        causeName: cause?.name,
        causeCode: cause?.code,
        causeMessage: cause?.message,
      });
      if (isConnectivityFailure(err)) {
        offlineFallback = true;
      }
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
        archivedCount={archivedCount}
        currentView="home"
      />

      {/* Main Container */}
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6">
        <NotesFeed
          initialNotes={notes}
          categories={categories}
          initialLabels={userLabels}
          offlineFallback={offlineFallback}
          initialArchivedCount={archivedCount}
        />
      </main>
    </div>
  );
}
