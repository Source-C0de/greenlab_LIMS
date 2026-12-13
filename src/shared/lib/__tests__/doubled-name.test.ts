import { describe, expect, it } from "vitest";

import { collapseDoubledName, testRowLabels } from "@/shared/lib/doubled-name";

describe("collapseDoubledName", () => {
  it("collapses an exact half-repeat", () => {
    const doubled =
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey" +
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey";
    expect(collapseDoubledName(doubled)).toBe(
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey",
    );
  });

  it("collapses the other two corrupted catalogue rows", () => {
    expect(collapseDoubledName("Candid albicansCandid albicans")).toBe(
      "Candid albicans",
    );
    expect(collapseDoubledName("name08082025name08082025")).toBe(
      "name08082025",
    );
  });

  it("leaves a normal name untouched", () => {
    expect(collapseDoubledName("Total Plate Count")).toBe(
      "Total Plate Count",
    );
  });

  it("leaves a name that merely CONTAINS a repeat untouched", () => {
    // Not an exact half-repeat — the two halves differ.
    expect(collapseDoubledName("AcolyteAcolyteX")).toBe("AcolyteAcolyteX");
  });

  it("leaves an odd-length name untouched", () => {
    expect(collapseDoubledName("abcabcab")).toBe("abcabcab");
  });

  it("handles empty and blank input", () => {
    expect(collapseDoubledName("")).toBe("");
    expect(collapseDoubledName("   ")).toBe("");
  });

  it("trims before comparing the halves", () => {
    expect(collapseDoubledName("  HoneyHoney  ")).toBe("Honey");
  });

  it("does NOT collapse a name whose halves differ only by whitespace", () => {
    // "Honey Honey" is not an exact half-repeat — the halves are
    // "Honey " and "Honey". Collapsing it would be a guess.
    expect(collapseDoubledName(" Honey Honey ")).toBe("Honey Honey");
  });
});

describe("testRowLabels", () => {
  it("returns a null parameter when both names are the same string", () => {
    const name = "Analysis of Hydroxy-methyl-furfural (HMF) in Honey";
    expect(testRowLabels(name, name)).toEqual({
      test: name,
      parameter: null,
    });
  });

  it("returns a null parameter when the doubled name collapses onto itself", () => {
    const doubled =
      "Candid albicansCandid albicans";
    expect(testRowLabels(doubled, doubled)).toEqual({
      test: "Candid albicans",
      parameter: null,
    });
  });

  it("returns both labels when they genuinely differ", () => {
    expect(
      testRowLabels("Microbiological analysis", "E.coli"),
    ).toEqual({
      test: "Microbiological analysis",
      parameter: "E.coli",
    });
  });

  it("collapses the test name but keeps a distinct parameter name", () => {
    const doubled =
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey" +
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey";
    expect(testRowLabels(doubled, "HMF")).toEqual({
      test: "Analysis of Hydroxy-methyl-furfural (HMF) in Honey",
      parameter: "HMF",
    });
  });

  it("treats names that differ only in case as the same", () => {
    expect(testRowLabels("HMF in Honey", "hmf in honey")).toEqual({
      test: "HMF in Honey",
      parameter: null,
    });
  });
});
