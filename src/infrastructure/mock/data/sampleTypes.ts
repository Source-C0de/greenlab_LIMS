/**
 * The sample-type catalogue.
 *
 * These eight types mirror the backend's seeded catalogue
 * (`backend/app/db/seed.py` → `DEFAULT_SAMPLE_TYPES`). The frontend's
 * `Environmental` retired in favour of `Soil` + `Air`, and the backend's
 * `Cosmetics`, `Drugs` and `Proficiency test` were added.
 *
 * `codePrefix` opens the organised sample number (`FD-2026-0001`) — the same
 * prefix the backend mints from.
 */
export const sampleTypes = [
  {
    type: "Water",
    codePrefix: "WT",
    tests: ["pH", "Turbidity", "TDS", "Coliform", "Heavy Metals", "Chlorine"],
  },
  {
    type: "Soil",
    codePrefix: "SO",
    tests: ["pH", "Moisture", "Conductivity", "Heavy Metals"],
  },
  {
    type: "Food",
    codePrefix: "FD",
    tests: [
      "Moisture",
      "Fat",
      "Protein",
      "Ash",
      "Salmonella",
      "E.coli",
      "Aflatoxin",
    ],
  },
  {
    type: "Air",
    codePrefix: "AI",
    tests: ["PM2.5", "PM10", "SO2", "NOx", "CO", "VOC"],
  },
  {
    type: "Cosmetics",
    codePrefix: "CO",
    tests: [
      "pH",
      "Viscosity",
      "Microbial Limit",
      "Heavy Metals",
      "Preservative Efficacy",
    ],
  },
  {
    type: "Drugs",
    codePrefix: "DR",
    tests: ["Assay", "Dissolution", "Sterility", "Endotoxins", "Potency"],
  },
  {
    type: "Other",
    codePrefix: "MISC",
    tests: [],
  },
  {
    type: "Proficiency test",
    codePrefix: "PT",
    tests: [],
  },
];
