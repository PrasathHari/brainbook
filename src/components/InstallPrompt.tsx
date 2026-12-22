'use client';

import { useState, useEffect } from 'react';
import { Download, X, Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isDismissed, setIsDismissed] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    // Check if already in standalone mode
    if (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true
    ) {
      setIsInstalled(true);
      return;
    }

    // Check if iOS Safari
    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIosDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIosDevice);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    window.addEventListener('appinstalled', () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    });

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }

    if (!deferredPrompt) return;

    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
    }
    setDeferredPrompt(null);
  };

  // Only show if not installed, not dismissed, and either prompt available or iOS
  if (isInstalled || isDismissed || (!deferredPrompt && !isIOS)) {
    return null;
  }

  return (
    <div className="relative rounded-2xl p-3 sm:p-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md animate-in fade-in slide-in-from-top-2 duration-300">
      <button
        onClick={() => setIsDismissed(true)}
        className="absolute top-2.5 right-2.5 p-1 rounded-full text-blue-200 hover:text-white hover:bg-white/10 transition-colors"
        aria-label="Dismiss install prompt"
      >
        <X className="w-4 h-4" />
      </button>

      <div className="flex items-center gap-3 pr-8">
        <div className="p-2.5 rounded-xl bg-white/15 backdrop-blur-xs shrink-0">
          <Smartphone className="w-5 h-5 text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-semibold leading-tight">
            Install BrainBook App
          </h4>
          <p className="text-xs text-blue-100 mt-0.5 line-clamp-1">
            Install on your phone home screen for instant zero-friction note capture.
          </p>
        </div>
        <button
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-blue-700 text-xs font-semibold hover:bg-blue-50 transition-colors shadow-xs shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      </div>

      {showIOSGuide && (
        <div className="mt-3 pt-3 border-t border-white/20 text-xs text-blue-100 space-y-1 animate-in fade-in">
          <p className="font-medium text-white">To install on iPhone/iPad:</p>
          <p>
            1. Tap the <strong className="text-white">Share</strong> button in Safari toolbar (square with arrow up).
          </p>
          <p>
            2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
          </p>
        </div>
      )}
    </div>
  );
}

