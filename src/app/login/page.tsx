'use client';

import { useState, useEffect, Suspense } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Brain, Sparkles, Loader2, AlertCircle, WifiOff } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { DarkModeToggle } from '@/components/DarkModeToggle';

function LoginForm() {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const searchParams = useSearchParams();
  const errorParam = searchParams.get('error');

  useEffect(() => {
    const syncOnline = () => {
      setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
    };
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  const handleGoogleSignIn = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setErrorMessage(
        "You're offline. Connect to the internet before signing in with Google."
      );
      return;
    }

    try {
      setIsLoading(true);
      setErrorMessage(null);
      const supabase = createClient();
      const origin = window.location.origin;

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${origin}/auth/callback`,
        },
      });

      if (error) {
        setErrorMessage(error.message);
        setIsLoading(false);
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'An unexpected error occurred'
      );
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-8 sm:p-10 border border-slate-200 dark:border-slate-800 shadow-xl shadow-slate-200/50 dark:shadow-none text-center">
      <div className="inline-flex p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 mb-6">
        <Sparkles className="w-8 h-8" />
      </div>

      <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
        Capture at the speed of thought.
      </h1>
      <p className="mt-3 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
        Dump your thoughts, bookmarks, and todos. AI automatically categorizes and organizes everything for you.
      </p>

      {(isOffline || errorParam || errorMessage) && (
        <div
          role={isOffline ? 'status' : 'alert'}
          className={`mt-6 flex items-center gap-2 p-3 text-left rounded-xl border text-xs ${
            isOffline
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-300'
          }`}
        >
          {isOffline ? (
            <WifiOff className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>
            {errorMessage ||
              (isOffline
                ? "You're offline. Connect to the internet to sign in with Google."
                : 'Authentication failed. Please verify your Supabase Google OAuth setup.')}
          </span>
        </div>
      )}

      <div className="mt-8 space-y-4">
        <button
          onClick={handleGoogleSignIn}
          disabled={isLoading}
          className="w-full flex items-center justify-center gap-3 px-4 py-3.5 rounded-2xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750 hover:border-slate-400 shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          {isLoading ? (
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          ) : (
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
          )}
          <span>{isLoading ? 'Signing in...' : 'Continue with Google'}</span>
        </button>
      </div>

      <p className="mt-6 text-[11px] text-slate-400 dark:text-slate-500">
        Zero friction. Open, dump thoughts, close.
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-between p-6 sm:p-10 bg-slate-50 dark:bg-slate-950 transition-colors">
      {/* Header */}
      <div className="w-full max-w-md flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-blue-600 text-white shadow-sm">
            <Brain className="w-5 h-5" />
          </div>
          <span className="font-bold text-lg text-slate-900 dark:text-white tracking-tight">
            BrainBook
          </span>
        </div>
        <DarkModeToggle />
      </div>

      <Suspense fallback={<div className="w-full max-w-md h-96 rounded-3xl bg-white dark:bg-slate-900 animate-pulse" />}>
        <LoginForm />
      </Suspense>

      {/* Footer */}
      <footer className="text-xs text-slate-400 dark:text-slate-600 text-center">
        Powered by Gemini 2.0 & Supabase Postgres
      </footer>
    </div>
  );
}

