import { afterEach, describe, expect, it, vi } from "vitest";

const { notFound } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/navigation", () => ({ notFound }));

import DevLayout from "@/app/[locale]/dev/layout";

afterEach(() => {
  vi.unstubAllEnvs();
  notFound.mockClear();
});

describe("app/[locale]/dev layout guard", () => {
  it("404s in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SOLEN_DEV_PAGES", "");
    expect(() => DevLayout({ children: "kid" })).toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });
  it("renders children in production when SOLEN_DEV_PAGES=1", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SOLEN_DEV_PAGES", "1");
    expect(DevLayout({ children: "kid" })).toBe("kid");
    expect(notFound).not.toHaveBeenCalled();
  });
  it("renders children in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(DevLayout({ children: "kid" })).toBe("kid");
  });
});
