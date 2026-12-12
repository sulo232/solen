"use client";

import { useEffect, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { X, Download, Share } from "lucide-react";

const STORAGE_KEY = "solen_pwa_prompt_seen";
const BOOKING_KEY = "solen_has_booked";

/**
 * PWA install prompt — shown after first successful booking.
 * Uses `beforeinstallprompt` on Chrome/Android, shows manual instructions on iOS.
 */
export default function PWAInstallPrompt() {
  const t = useTranslations("pwa") as any;
  const [show, setShow] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const deferredPrompt = useRef<any>(null);

  useEffect(() => {
    // Don't show if already seen or no booking yet
    if (localStorage.getItem(STORAGE_KEY)) return;
    if (!localStorage.getItem(BOOKING_KEY)) return;

    // Check if already installed
    if (window.matchMedia("(display-mode: standalone)").matches) return;

    // Detect iOS
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    setIsIOS(ios);

    if (ios) {
      // iOS: show manual instructions
      setShow(true);
      return;
    }

    // Chrome/Android: listen for beforeinstallprompt
    const handler = (e: Event) => {
      e.preventDefault();
      deferredPrompt.current = e;
      setShow(true);
    };

    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (deferredPrompt.current) {
      deferredPrompt.current.prompt();
      await deferredPrompt.current.userChoice;
    }
    dismiss();
  };

  const dismiss = () => {
    localStorage.setItem(STORAGE_KEY, "1");
    setShow(false);
  };

  if (!show) return null;

  return (
    <div className="fixed bottom-20 left-4 right-4 sm:left-auto sm:right-4 sm:w-80 z-70 animate-in slide-in-from-bottom-4">
      <div className="bg-white rounded-[12px] shadow-warm-lg border border-s-border p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-s-ink/10 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5 text-s-accent" />
            </div>
            <div>
              <p className="font-heading text-[14px] font-[400] leading-5 text-s-ink">
                {t("title")}
              </p>
              <p className="text-[14px] font-[400] leading-5 text-s-ink-2 mt-0.5">
                {t("subtitle")}
              </p>
            </div>
          </div>
          <button onClick={dismiss} aria-label={t("dismiss")} className="text-s-ink/30 hover:text-s-ink-2 p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <div className="mt-3 flex items-center gap-2 text-[14px] font-[400] leading-5 text-s-ink-2 bg-s-bg-surface rounded-input p-2.5">
            <Share className="w-4 h-4 shrink-0 text-s-accent" />
            <span>{t("iosInstructions")}</span>
          </div>
        ) : (
          <button
            onClick={handleInstall}
            className="mt-3 w-full py-2 bg-s-ink text-white text-[14px] font-[500] leading-5 rounded-pill hover:brightness-[1.06] active:scale-[0.97] transition-[transform,filter] duration-150"
          >
            {t("installButton")}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Call this after a successful booking to enable the PWA prompt.
 */
export function markFirstBooking() {
  if (typeof window !== "undefined") {
    localStorage.setItem(BOOKING_KEY, "1");
  }
}
