'use client';

import { useState } from 'react';
import { X, Share2, Users, Trash2, Loader2, Shield, WifiOff } from 'lucide-react';
import { type ShareAccessLevel } from '@/db/schema';
import { type NoteShareInfo } from '@/actions/notes';
import {
  shareNote,
  updateNoteShareAccess,
  removeNoteShare,
} from '@/actions/shares';

interface ShareModalProps {
  noteId: string;
  shares: NoteShareInfo[];
  isOnline?: boolean;
  onClose: () => void;
  onSharesChange: (noteId: string, nextShares: NoteShareInfo[]) => void;
}

export function ShareModal({
  noteId,
  shares,
  isOnline = true,
  onClose,
  onSharesChange,
}: ShareModalProps) {
  const [email, setEmail] = useState('');
  const [accessLevel, setAccessLevel] = useState<ShareAccessLevel>('read');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isOfflineNote = noteId.startsWith('offline-') || !isOnline;

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || isSubmitting || isOfflineNote) return;

    setIsSubmitting(true);
    setError(null);
    try {
      const result = await shareNote(noteId, email.trim(), accessLevel);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSharesChange(noteId, result.shares);
      setEmail('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to share note'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangeAccess = async (
    targetUserId: string,
    nextAccess: ShareAccessLevel
  ) => {
    if (updatingUserId || isOfflineNote) return;
    setUpdatingUserId(targetUserId);
    setError(null);
    try {
      const result = await updateNoteShareAccess(noteId, targetUserId, nextAccess);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSharesChange(noteId, result.shares);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update access'
      );
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRemove = async (targetUserId: string) => {
    if (updatingUserId || isOfflineNote) return;
    setUpdatingUserId(targetUserId);
    setError(null);
    try {
      const result = await removeNoteShare(noteId, targetUserId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSharesChange(noteId, result.shares);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to remove access'
      );
    } finally {
      setUpdatingUserId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share and manage access"
        data-testid="share-modal"
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Share &amp; Manage Access
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Grant read-only or edit access to other BrainBook users
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isOfflineNote && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              {noteId.startsWith('offline-')
                ? 'Sync this offline note online before sharing it.'
                : 'Reconnect to the internet to manage sharing access.'}
            </span>
          </div>
        )}

        <form onSubmit={handleShare} className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Collaborator email..."
              aria-label="Collaborator email"
              disabled={isOfflineNote || isSubmitting}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-blue-500"
            />
            <select
              value={accessLevel}
              onChange={(e) =>
                setAccessLevel(e.target.value === 'edit' ? 'edit' : 'read')
              }
              aria-label="Access level"
              disabled={isOfflineNote || isSubmitting}
              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="read">Read only</option>
              <option value="edit">Can edit</option>
            </select>
            <button
              type="submit"
              disabled={!email.trim() || isSubmitting || isOfflineNote}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors shrink-0"
            >
              {isSubmitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <span>Share</span>
              )}
            </button>
          </div>
        </form>

        {error && (
          <p
            role="alert"
            className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-xl px-3 py-2"
          >
            {error}
          </p>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
            <Users className="w-3.5 h-3.5" />
            <span>People with access</span>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-1.5">
            <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-medium">
                <Shield className="w-3.5 h-3.5 text-blue-500" />
                <span>You</span>
              </div>
              <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                Owner
              </span>
            </div>

            {shares.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 px-2 py-1.5">
                Only you currently have access to this item.
              </p>
            ) : (
              shares.map((share) => (
                <div
                  key={share.userId}
                  data-testid={`share-row-${share.email}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-slate-100 dark:border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                      {share.displayName || share.email}
                    </p>
                    {share.displayName && (
                      <p className="text-[11px] text-slate-400 truncate">
                        {share.email}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      value={share.accessLevel}
                      onChange={(e) =>
                        void handleChangeAccess(
                          share.userId,
                          e.target.value === 'edit' ? 'edit' : 'read'
                        )
                      }
                      aria-label={`Access level for ${share.email}`}
                      disabled={updatingUserId === share.userId || isOfflineNote}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none"
                    >
                      <option value="read">Read only</option>
                      <option value="edit">Can edit</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => void handleRemove(share.userId)}
                      disabled={updatingUserId === share.userId || isOfflineNote}
                      aria-label={`Remove access for ${share.email}`}
                      title="Remove access"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
