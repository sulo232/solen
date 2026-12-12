"use client";

import { useState, useEffect } from "react";
import { ChevronDown, Sparkles, X, Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { motion, AnimatePresence } from "motion/react";

interface InlinePrefsPanelProps {
  onSave: (prefs: Record<string, string | null>) => void;
  onDismiss: () => void;
}

const L: Record<string, {
  banner: string; bannerSub: string; expand: string;
  genderLabel: string; textureLabel: string; lengthLabel: string;
  save: string; dismiss: string;
  female: string; male: string; allPref: string;
  straight: string; wavy: string; curly: string; coily: string;
  short: string; medium: string; long: string;
}> = {
  de: {
    banner: "Personalisieren Sie Ihren Feed", bannerSub: "Wählen Sie Ihre Präferenzen für bessere Empfehlungen",
    expand: "Einrichten", genderLabel: "Styles für", textureLabel: "Haartyp", lengthLabel: "Länge",
    save: "Speichern", dismiss: "Später",
    female: "Frauen", male: "Männer", allPref: "Alle",
    straight: "Glatt", wavy: "Wellig", curly: "Lockig", coily: "Kraus",
    short: "Kurz", medium: "Mittel", long: "Lang",
  },
  en: {
    banner: "Personalize your feed", bannerSub: "Set your preferences for better recommendations",
    expand: "Set up", genderLabel: "Styles for", textureLabel: "Hair type", lengthLabel: "Length",
    save: "Save", dismiss: "Later",
    female: "Women", male: "Men", allPref: "All",
    straight: "Straight", wavy: "Wavy", curly: "Curly", coily: "Coily",
    short: "Short", medium: "Medium", long: "Long",
  },
  fr: {
    banner: "Personnaliser votre fil", bannerSub: "Définissez vos préférences pour de meilleures recommandations",
    expand: "Configurer", genderLabel: "Styles pour", textureLabel: "Type", lengthLabel: "Longueur",
    save: "Enregistrer", dismiss: "Plus tard",
    female: "Femmes", male: "Hommes", allPref: "Tous",
    straight: "Lisses", wavy: "Ondulés", curly: "Bouclés", coily: "Crépus",
    short: "Courts", medium: "Moyens", long: "Longs",
  },
  it: {
    banner: "Personalizza il tuo feed", bannerSub: "Imposta le tue preferenze per consigli migliori",
    expand: "Configura", genderLabel: "Stili per", textureLabel: "Tipo", lengthLabel: "Lunghezza",
    save: "Salva", dismiss: "Dopo",
    female: "Donne", male: "Uomini", allPref: "Tutti",
    straight: "Lisci", wavy: "Mossi", curly: "Ricci", coily: "Crespi",
    short: "Corti", medium: "Medi", long: "Lunghi",
  },
};

export default function InlinePrefsPanel({ onSave, onDismiss }: InlinePrefsPanelProps) {
  const locale = useLocale();
  const t = L[locale] ?? L.en;
  const tCommon = useTranslations("common");

  const [expanded, setExpanded] = useState(false);
  const [gender, setGender] = useState<string | null>(null);
  const [texture, setTexture] = useState<string | null>(null);
  const [length, setLength] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const pillClass = (active: boolean) =>
    `px-3.5 py-2 rounded-pill text-[13px] font-[600] leading-[18px] font-heading border transition-[background-color,color,box-shadow] duration-150 cursor-pointer ${
 active
 ? "border-s-ink bg-s-bg-sunken text-s-ink"
 : "border-s-ink/[0.08] text-s-ink-2 hover:border-s-ink/40"
 }`;

  const handleSave = () => {
    onSave({
      disc_gender: gender,
      disc_hair_texture: texture,
      disc_hair_length: length,
      disc_profile_set: "true",
    });
    setSaved(true);
    setTimeout(() => onDismiss(), 800);
  };

  if (saved) {
    return (
      <motion.div
        initial={{ opacity: 1, height: "auto" }}
        animate={{ opacity: 0, height: 0 }}
        transition={{ duration: 0.4, delay: 0.3 }}
        className="overflow-hidden"
      >
        <div className="rounded-input border border-s-success/20 p-4 flex items-center gap-3 bg-s-success/[0.06]">
          <Check size={16} strokeWidth={1.9} className="text-s-success" />
          <p className="text-[14px] font-[400] leading-5 font-heading text-s-success">{tCommon("saved")}</p>
        </div>
      </motion.div>
    );
  }

  // V3-D346 (2026-05-29): resting border accent→s-border (A9); pills + icon + label swept to ink.
  return (
    <div className="rounded-[12px] border border-s-border overflow-hidden bg-s-bg-sunken">
      {/* Collapsed banner */}
      <button
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="w-full flex items-center gap-3 px-4 py-3.5 text-left"
      >
        <div className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 bg-s-ink/10">
          <Sparkles size={14} strokeWidth={1.6} className="text-s-ink-2" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-[400] leading-5 font-heading text-s-ink">{t.banner}</p>
          <p className="text-[14px] font-[400] leading-5 font-body text-s-ink/45 mt-0.5">{t.bannerSub}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!expanded && (
            <span className="text-[14px] font-[400] leading-5 font-heading text-s-ink-2">
              {t.expand}
            </span>
          )}
          <ChevronDown
            size={14} strokeWidth={1.6}
            className={`text-s-ink-2 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
          />
        </div>
      </button>

      {/* Expanded preference pills */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 space-y-4 border-t border-s-ink/[0.05] pt-3">
              {/* Gender */}
              <div>
                <p className="text-[14px] font-[400] leading-5 font-heading text-s-ink-2 mb-2">{t.genderLabel}</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { v: "female", l: t.female },
                    { v: "male", l: t.male },
                    { v: "unisex", l: t.allPref },
                  ].map((g) => (
                    <button key={g.v} aria-pressed={gender === g.v} onClick={() => setGender(gender === g.v ? null : g.v)} className={pillClass(gender === g.v)}>
                      {g.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* Texture */}
              <div>
                <p className="text-[14px] font-[400] leading-5 font-heading text-s-ink-2 mb-2">{t.textureLabel}</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { v: "straight", l: t.straight },
                    { v: "wavy", l: t.wavy },
                    { v: "curly", l: t.curly },
                    { v: "coily", l: t.coily },
                  ].map((tx) => (
                    <button key={tx.v} aria-pressed={texture === tx.v} onClick={() => setTexture(texture === tx.v ? null : tx.v)} className={pillClass(texture === tx.v)}>
                      {tx.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* Length */}
              <div>
                <p className="text-[14px] font-[400] leading-5 font-heading text-s-ink-2 mb-2">{t.lengthLabel}</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { v: "short", l: t.short },
                    { v: "medium", l: t.medium },
                    { v: "long", l: t.long },
                  ].map((ln) => (
                    <button key={ln.v} aria-pressed={length === ln.v} onClick={() => setLength(length === ln.v ? null : ln.v)} className={pillClass(length === ln.v)}>
                      {ln.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={onDismiss}
                  className="px-4 py-2.5 rounded-pill border border-s-ink/[0.08] text-[14px] font-[400] leading-5 font-heading text-s-ink/40 hover:border-s-border transition-colors"
                >
                  {t.dismiss}
                </button>
                <button
                  onClick={handleSave}
                  className="flex-1 py-2.5 rounded-pill text-white text-[15px] font-[600] font-heading active:scale-[0.97] transition-[transform,filter] duration-150 bg-s-ink shadow-elevation-2"
                >
                  {t.save}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
