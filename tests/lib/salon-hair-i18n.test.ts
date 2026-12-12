import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import de from "@/messages/de.json";
import fr from "@/messages/fr.json";
import italian from "@/messages/it.json";

const state = vi.hoisted(() => ({ locale: "en" }));
vi.mock("next-intl", () => ({ useTranslations: (namespace: string) => {
  const dictionaries: Record<string, any> = { en, de, fr, it: italian };
  const scope = dictionaries[state.locale][namespace];
  const translate = (key: string) => {
    if (!(key in scope)) throw new Error(`Missing ${namespace}.${key}`);
    return scope[key];
  };
  translate.has = (key: string) => key in scope;
  return translate;
} }));
vi.mock("@/lib/booking-context", () => ({ useBooking: () => ({ formData: { services: [], customerNote: "" }, goToStep: vi.fn(), updateFormData: vi.fn() }) }));
vi.mock("@/app/[locale]/_components/primitives", () => ({ Avatar: () => null, useEnterMotion: () => ({}) }));
vi.mock("motion/react", () => ({ motion: { div: "div" } }));
vi.mock("next/link", () => ({ default: (props: any) => React.createElement("a", props, props.children) }));
import HairStep from "@/components-legacy/booking/HairStep";
import { SalonBreadcrumb } from "@/app/[locale]/_components/salon/SalonBreadcrumb";
import { HAIR_OPTS, HAIR_LENGTH_OPTS, HAIR_THICKNESS_OPTS, HAIR_BEARD_OPTS } from "@/app/[locale]/onboarding/beautyFields";

describe("booking and salon locale labels", () => {
  it.each([
    ["en", "Straight", "Very long", "No beard", "Hair Salon"],
    ["de", "Glatt", "Sehr lang", "Kein Bart", "Coiffeur"],
    ["fr", "Lisse", "Très longs", "Sans barbe", "Coiffeur"],
    ["it", "Lisci", "Molto lunghi", "Senza barba", "Parrucchiere"],
  ])("renders hair and category labels in %s", (locale, hair, length, beard, category) => {
    state.locale = locale;
    const rendered = renderToStaticMarkup(React.createElement(HairStep, { staff: null, showBeard: true }));
    expect(rendered).toContain(hair); expect(rendered).toContain(length); expect(rendered).toContain(beard);
    const breadcrumb = renderToStaticMarkup(React.createElement(SalonBreadcrumb, { salon: { categories: ["coiffeur"], name: "Fixture", postal_code: "" } as any, locale }));
    expect(breadcrumb).toContain(category);
  });
  it("keeps the stored option values unchanged", () => {
    expect(HAIR_OPTS.map((o) => o.value)).toEqual(["straight", "wavy", "curly", "coily", "unknown"]);
    expect(HAIR_LENGTH_OPTS.map((o) => o.value)).toEqual(["short", "medium", "long", "very_long"]);
    expect(HAIR_THICKNESS_OPTS.map((o) => o.value)).toEqual(["thin", "medium", "thick"]);
    expect(HAIR_BEARD_OPTS.map((o) => o.value)).toEqual(["none", "short", "full"]);
  });
});
