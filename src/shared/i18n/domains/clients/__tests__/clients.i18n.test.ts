/**
 * The clients i18n vertical — key parity and the canonical label set.
 *
 * Two things are pinned here:
 *
 *  1. **Key parity.** The AR table is typed against the EN table, so a MISSING
 *     key is a compile error. But an EXTRA key still compiles, and a key
 *     whose AR value is empty renders as a blank label. Some labels are
 *     deliberately blank (`columnActions` heads an icon-only column), so the
 *     rule is not "no blanks" — it is "the two tables agree on which labels
 *     are blank", and "no AR value is blank where the EN one is not".
 *
 *  2. **The canonical strings.** The eight contact-block labels were pasted
 *     by the user and are also pinned by the printed quotation's customer
 *     block (`QuotationPreview.tsx`). A client must not see "VAT number" on
 *     one screen and "VAT Ref." on another, so the wording is asserted here
 *     rather than left to review.
 */

import { describe, expect, it } from "vitest";
import { clientsLabels } from "@/shared/i18n/domains/clients/clients.en";
import { clientsLabelsAr } from "@/shared/i18n/domains/clients/clients.ar";
import { clientsLabelsByLanguage } from "@/shared/i18n/domains/clients";

describe("clients i18n — key parity", () => {
  it("has the same key set in EN and AR", () => {
    const en = Object.keys(clientsLabels).sort();
    const ar = Object.keys(clientsLabelsAr).sort();
    expect(ar).toEqual(en);
  });

  it("has an empty AR value only where the EN value is also empty", () => {
    // Some labels are deliberately blank — `columnActions` heads an
    // icon-only column. A key that is populated in EN but blank in AR would
    // render as an empty header in the RTL layout, so the two tables must
    // agree on which labels are blank.
    const enBlank = new Set(
      Object.entries(clientsLabels)
        .filter(([, value]) => value.trim().length === 0)
        .map(([key]) => key),
    );
    const arBlank = Object.entries(clientsLabelsAr)
      .filter(([, value]) => value.trim().length === 0)
      .map(([key]) => key);

    expect(arBlank.sort()).toEqual([...enBlank].sort());
  });

  it("exposes both languages through the by-language map", () => {
    expect(clientsLabelsByLanguage.en).toBe(clientsLabels);
    expect(clientsLabelsByLanguage.ar).toBe(clientsLabelsAr);
  });
});

describe("clients i18n — the canonical contact-block labels", () => {
  it("uses the agreed EN wording", () => {
    expect(clientsLabels.mobile).toBe("Mobile");
    expect(clientsLabels.building).toBe("Building");
    expect(clientsLabels.address).toBe("Address");
    expect(clientsLabels.city).toBe("City");
    expect(clientsLabels.area).toBe("Area");
    expect(clientsLabels.postalCode).toBe("Post code");
    expect(clientsLabels.country).toBe("Country");
    expect(clientsLabels.vatNo).toBe("VAT Ref.");
  });

  it("uses the agreed AR wording", () => {
    expect(clientsLabelsAr.mobile).toBe("رقم الجوال");
    expect(clientsLabelsAr.building).toBe("المبنى");
    expect(clientsLabelsAr.address).toBe("العنوان");
    expect(clientsLabelsAr.city).toBe("المدينة");
    expect(clientsLabelsAr.area).toBe("المنطقة");
    expect(clientsLabelsAr.postalCode).toBe("الرمز البريدي");
    expect(clientsLabelsAr.country).toBe("الدولة");
    expect(clientsLabelsAr.vatNo).toBe("الرقم الضريبي للعميل");
  });
});
