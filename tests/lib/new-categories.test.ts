import { describe, it, expect, vi, beforeEach } from "vitest";

const generateContent = vi.fn();
vi.mock("@/lib/ai/gemini", () => ({ getGeminiModel: () => ({ generateContent }) }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ GEMINI_API_KEY: "test" }) }));

import { salonCategory } from "@/lib/validations";
import { generateCategoryListSchema } from "@/lib/seo";
import { getCategoryNavGroups } from "@/lib/dashboard/category-nav";
import { getPortfolioCategoriesForSalon } from "@/lib/portfolio-categories";
import { detectCategory } from "@/lib/search/category-detect";
import { safeCategory } from "@/app/[locale]/_components/salon/_shared";

describe("physio and fitness categories", () => {
  beforeEach(() => generateContent.mockReset());

  it("the canonical enum accepts the new slugs and still rejects unknown ones", () => {
    expect(salonCategory.safeParse("physio").success).toBe(true);
    expect(salonCategory.safeParse("fitness").success).toBe(true);
    expect(salonCategory.safeParse("therapy").success).toBe(false);
  });

  it("structured data names the right schema.org business type", () => {
    const schema = generateCategoryListSchema("physio", [
      { name: "A", slug: "a", categories: ["physio"] },
      { name: "B", slug: "b", categories: ["fitness"] },
      { name: "C", slug: "c", categories: ["spa"] },
    ]);
    const types = schema.itemListElement.map((e: { item: { "@type": string } }) => e.item["@type"]);
    expect(types).toEqual(["Physiotherapy", "ExerciseGym", "DaySpa"]);
  });

  it("a physio salon gets no empty dashboard nav group; a multi-category salon keeps its existing group", () => {
    expect(getCategoryNavGroups(["physio"])).toEqual([]);
    expect(getCategoryNavGroups(["fitness", "spa"]).map((g) => g.category)).toEqual(["spa"]);
  });

  it("portfolio offers the generic bucket for the new categories", () => {
    expect(getPortfolioCategoriesForSalon(["physio"]).map((c) => c.key)).toEqual(["other"]);
  });

  it("search detection can return the new categories and lists them in the prompt", async () => {
    generateContent.mockResolvedValue({ response: { text: () => "physio\n" } });
    expect(await detectCategory("rücken physiotherapie")).toBe("physio");
    const prompt = String(generateContent.mock.calls[0][0]);
    expect(prompt).toContain("physio, fitness");
    expect(prompt).toContain("Massage and wellness are spa");
    generateContent.mockResolvedValue({ response: { text: () => "therapy" } });
    expect(await detectCategory("x")).toBeNull();
  });

  it("salon cards fall back to a launch colorway instead of an unsupported category", () => {
    expect(safeCategory(["physio"])).toBe("coiffeur");
    expect(safeCategory(["nails", "physio"])).toBe("nails");
  });
});
