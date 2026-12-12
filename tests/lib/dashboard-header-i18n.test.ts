import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import de from "@/messages/de.json";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import italian from "@/messages/it.json";

const h = vi.hoisted(() => ({ locale: "en", router: { push: vi.fn(), refresh: vi.fn() } }));
vi.mock("next-intl", () => ({
  useLocale: () => h.locale,
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) => {
    const messages: Record<string, any> = { en, de, fr, it: italian };
    const value = namespace.split(".").reduce((o, k) => o?.[k], messages[h.locale])?.[key];
    if (typeof value !== "string") throw new Error(`Missing ${namespace}.${key}`);
    return value.replace(/\{(\w+)\}/g, (_, name) => String(params?.[name] ?? ""));
  },
}));
vi.mock("next/navigation", () => ({ usePathname: () => `/${h.locale}/dashboard/calendar`, useRouter: () => h.router }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: any) => React.createElement("a", props, children) }));
vi.mock("next/image", () => ({ default: (props: any) => React.createElement("img", props) }));
vi.mock("motion/react", () => ({ motion: { div: "div", aside: "aside" }, AnimatePresence: ({ children }: any) => children }));
vi.mock("@/app/[locale]/_components/primitives", () => ({ Skeleton: () => null }));
vi.mock("@/components-legacy/dashboard/CommandPalette", () => ({ default: ({ isOpen, open }: any) => React.createElement("div", { "data-palette": String(isOpen ?? open) }) }));
import DashboardLayout from "@/components-legacy/dashboard/DashboardLayout";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => url === "/api/profile"
    ? { id: "owner", role: "salon_owner", salon_id: "one" }
    : { salon: { id: "one" }, salons: [{ id: "one", name: "One" }, { id: "two", name: "Two" }] } })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each([
  ["en", "Open menu", "Close menu", "Open search (Ctrl+K)", "Switch salon", "Notifications", "Calendar"],
  ["de", "Menü öffnen", "Menü schließen", "Suche öffnen (Ctrl+K)", "Salon wechseln", "Benachrichtigungen", "Kalender"],
  ["fr", "Ouvrir le menu", "Fermer le menu", "Ouvrir la recherche (Ctrl+K)", "Changer de salon", "Notifications", "Calendrier"],
  ["it", "Apri il menu", "Chiudi il menu", "Apri la ricerca (Ctrl+K)", "Cambia salone", "Notifiche", "Calendario"],
])("renders and opens localized dashboard controls in %s", async (locale, open, close, search, switcher, notifications, calendar) => {
  h.locale = locale;
  let tree: any;
  await act(async () => { tree = create(React.createElement(DashboardLayout, { children: "content" })); });
  const controls = (label: string) => tree.root.findAll((n: any) => n.type === "button" && n.props["aria-label"] === label);
  for (const label of [open, search, switcher, notifications]) {
    const button = controls(label).at(-1);
    expect(button).toBeTruthy();
    expect(button.props.className).toMatch(/(?:w-11|min-w-11)/);
    expect(button.props.className).toMatch(/(?:h-11|min-h-11)/);
  }
  const calendarLink = tree.root.findAll((n: any) => n.type === "a" && n.props["aria-label"] === calendar)[0];
  expect(calendarLink).toBeTruthy();
  expect(calendarLink.findAllByType("span").some((span: any) => span.children.includes(calendar))).toBe(true);
  await act(async () => controls(open)[0].props.onClick());
  expect(controls(close)).toHaveLength(1);
  expect(controls(close)[0].props.className).toMatch(/w-11.*h-11|h-11.*w-11/);
  expect(tree.root.findAll((n: any) => n.type === "a" && n.children.some((c: any) => typeof c !== "string" && c?.children?.includes(calendar))).length).toBeGreaterThan(0);
  await act(async () => controls(close)[0].props.onClick());
  await act(async () => controls(switcher).at(-1).props.onClick());
  expect(tree.root.findAllByType("button").some((button: any) => button.children.some((child: any) => typeof child !== "string" && child?.children?.some((v: any) => typeof v !== "string" && v?.children?.includes("Two"))))).toBe(true);
  await act(async () => controls(search).at(-1).props.onClick());
  expect(tree.root.findByProps({ "data-palette": "true" })).toBeTruthy();
  await act(async () => tree.unmount());
});
