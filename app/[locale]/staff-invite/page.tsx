"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import Link from "next/link";
import { motion } from "motion/react";
import { Users, Check, AlertTriangle } from "lucide-react";
import Spinner from "@/components-legacy/ui/Spinner";

export default function StaffInvitePage() {
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const locale = useLocale();
  const token = searchParams.get("token");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [salonName, setSalonName] = useState<string | null>(null);
  const [inviteName, setInviteName] = useState<string | null>(null);

  // We show the token info and an accept button
  // On accept, call the API which links the account

  useEffect(() => {
    if (!token) setError("Kein Token angegeben");
  }, [token]);

  const handleAccept = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/staff/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.redirect) {
          // Need to log in first
          window.location.href = data.redirect;
          return;
        }
        throw new Error(data.error ?? "Fehler");
      }
      setSalonName(data.salon_name ?? null);
      setInviteName(data.staff_name ?? null);
      setSuccess(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fehler");
    } finally {
      setLoading(false);
    }
  };

  const labels = {
    de: {
      title: "Team-Einladung",
      desc: "Sie wurden eingeladen, einem Salon-Team beizutreten.",
      accept: "Einladung annehmen",
      success: "Willkommen im Team!",
      successDesc: "Sie können jetzt auf das Dashboard zugreifen.",
      goToDashboard: "Zum Dashboard",
      noToken: "Ungültiger Einladungslink",
      role: "Mitarbeiter",
    },
    en: {
      title: "Team Invitation",
      desc: "You have been invited to join a store team.",
      accept: "Accept Invitation",
      success: "Welcome to the team!",
      successDesc: "You can now access the dashboard.",
      goToDashboard: "Go to Dashboard",
      noToken: "Invalid invitation link",
      role: "Staff Member",
    },
  };
  const l = labels[locale as "de" | "en"] ?? labels.de;

  return (
    <div className="min-h-screen bg-s-bg-surface flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-[12px] border border-s-border max-w-md w-full p-8"
      >
        {success ? (
          <div className="text-center">
            <div className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center bg-s-ink/10">
              <Check size={24} strokeWidth={2.4} className="text-s-success" />
            </div>
            <h2 className="font-display text-[20px] font-[700] leading-[1.25] tracking-[-0.01em] text-s-ink mb-2">{l.success}</h2>
            {salonName && <p className="text-sm text-s-ink-2 mb-1">{salonName}</p>}
            <p className="text-sm text-s-ink-2 mb-6">{l.successDesc}</p>
            <Link href={`/${locale}/dashboard`} className="inline-block px-6 py-2.5 rounded-btn bg-s-ink text-white text-[15px] font-[600] hover:brightness-[1.06] transition-colors">
              {l.goToDashboard}
            </Link>
          </div>
        ) : error ? (
          <div className="text-center">
            <div className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center bg-s-warning-bg">
              <AlertTriangle size={24} strokeWidth={2.4} className="text-s-warning" />
            </div>
            <p className="text-sm text-s-ink/70">{error === "Kein Token angegeben" ? l.noToken : error}</p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-full bg-s-ink/10 flex items-center justify-center">
                <Users size={22} strokeWidth={2.2} className="text-s-ink" />
              </div>
              <div>
                <h1 className="font-display text-[30px] font-[700] leading-9 tracking-[-0.02em] text-s-ink">{l.title}</h1>
                <p className="text-[14px] leading-5 text-s-ink-2">{l.role}</p>
              </div>
            </div>

            <p className="text-sm text-s-ink-2 mb-6">{l.desc}</p>

            <button
              onClick={handleAccept}
              disabled={loading || !token}
              className="w-full py-3 rounded-btn bg-s-ink text-white font-[600] text-[15px] hover:brightness-[1.06] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading && <Spinner size="sm" invert />}
              {l.accept}
            </button>
          </>
        )}
      </motion.div>
    </div>
  );
}
