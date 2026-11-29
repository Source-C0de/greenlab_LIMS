
/**
 * The specification types live in the DOMAIN layer
 * (`src/domain/specification/model.ts`), not here. This file used to own
 * the shape, which meant a real backend would have had to rewrite every
 * consumer. Infrastructure depends on domain, never the reverse — so the
 * types are re-exported here for the consumers that import them from this
 * module, and the store below implements the domain's contract.
 */
export type {
  SpecParameter,
  SpecParameterLimitType,
  SpecTest,
  Specification,
  SpecificationStatus,
} from "@/domain/specification/model";

import type {
  SpecParameter,
  SpecTest,
  Specification,
} from "@/domain/specification/model";

export interface ParameterMaster {
  id: string;
  name: string;
  method: string;
  unit: string;
  category: string;
}

export interface TestMaster {
  id: string;
  testCode: string;
  testName: string;
  testParameter: string;
  methodType: string;
  methodReference: string;
  sampleType: string;
  referenceNo: string;
  sopCode: string;
  warehouseItems: string;
  // The single specification this test is linked to. A test belongs to
  // exactly one specification (e.g. Salmonella Detection → Drinking Water).
  specificationId?: string;
  // Per-parameter details serialized as a JSON string. Each entry has
  // { id, name, methodReference, limitRange, limitType, method?, unit?, category? }.
  // Older records without this field fall back gracefully.
  parameterDetails?: string;
}

// A single parameter row attached to a test. Mirrors the shape used in
// SpecParameter so the dashboards stay consistent.
export type TestLimitType =
  | 'Range'
  | 'Max Only'
  | 'Min Only'
  | 'Exact Value'
  | 'Pass / Fail'
  | 'Text'
  | 'Not Detected';

export interface TestParameterRow {
  id: string;
  name: string;
  methodReference: string;
  limitRange: string;
  limitType: TestLimitType;
  // Optional metadata inherited from the library entry, if any.
  method?: string;
  unit?: string;
  mu?: string; // Measurement Uncertainty
  category?: string;
  // True if this row was created inline (not picked from the library).
  isCustom?: boolean;
}

export const parameterLibrary: ParameterMaster[] = [
  { id: 'PM-001', name: 'pH', method: 'Electrometric', unit: 'pH', category: 'Chemical' },
  { id: 'PM-002', name: 'TDS', method: 'Gravimetric', unit: 'mg/L', category: 'Physical' },
  { id: 'PM-003', name: 'Chloride', method: 'Titration', unit: 'mg/L', category: 'Chemical' },
  { id: 'PM-004', name: 'Hardness', method: 'EDTA Titration', unit: 'mg/L', category: 'Chemical' },
  { id: 'PM-005', name: 'E.coli', method: 'Membrane Filtration', unit: 'CFU/100ml', category: 'Microbiology' },
  { id: 'PM-006', name: 'Conductivity', method: 'Conductometry', unit: 'µS/cm', category: 'Physical' },
  { id: 'PM-007', name: 'Moisture', method: 'Loss on Drying', unit: '%', category: 'Physical' },
  { id: 'PM-008', name: 'Viscosity', method: 'Brookfield', unit: 'cP', category: 'Physical' },
  { id: 'PM-009', name: 'Color', method: 'Visual', unit: 'Platinum-Cobalt', category: 'Physical' },
];

export const mockSpecifications: Specification[] = [
  {
    id: 'SPEC-DW-001',
    code: 'SPEC-DW-001',
    name: 'Drinking Water Standard',
    productName: 'Drinking Water',
    status: 'Approved',
    category: 'Water',
    issuanceDate: '2024-01-01',
    defaultPrice: 350,
    parameters: [
      { parameterId: 'PM-001', name: 'pH', method: 'Electrometric', unit: 'pH', sopCode: 'SOP-PM-001', tests: 'pH', referenceNo: 'REF-CH-PM-001', limitRange: '6.5 - 8.5', min: 6.5, max: 8.5, target: 7.5, limitType: 'Range', mandatory: true },
      { parameterId: 'PM-003', name: 'Chloride', method: 'Titration', unit: 'mg/L', sopCode: 'SOP-PM-003', tests: 'Chloride', referenceNo: 'REF-CH-PM-003', limitRange: '0 - 250', min: null, max: 250, target: null, limitType: 'Max Only', mandatory: true },
      { parameterId: 'PM-005', name: 'E.coli', method: 'Membrane Filtration', unit: 'CFU/100ml', sopCode: 'SOP-PM-005', tests: 'E.coli', referenceNo: 'REF-MI-PM-005', limitRange: 'Absent', min: null, max: null, target: 'Absent', limitType: 'Pass / Fail', mandatory: true },
      { parameterId: 'PM-009', name: 'Color', method: 'Visual', unit: 'Platinum-Cobalt', sopCode: 'SOP-PM-009', tests: 'Color', referenceNo: 'REF-PH-PM-009', limitRange: 'Clear', min: null, max: null, target: 'Clear', limitType: 'Text', mandatory: false },
    ],
    parameterCount: 4,
  },
  {
    id: 'SPEC-W-002',
    code: 'SPEC-W-002',
    name: 'Industrial Waste Water',
    productName: 'Industrial Waste Water',
    status: 'Pending',
    category: 'Water',
    issuanceDate: '2024-05-01',
    defaultPrice: 420,
    parameters: [
      { parameterId: 'PM-001', name: 'pH', method: 'Electrometric', unit: 'pH', sopCode: 'SOP-PM-001', tests: 'pH', referenceNo: 'REF-CH-PM-001', limitRange: '5.5 - 9.5', min: 5.5, max: 9.5, target: 7.0, limitType: 'Range', mandatory: true },
      { parameterId: 'PM-002', name: 'TDS', method: 'Gravimetric', unit: 'mg/L', sopCode: 'SOP-PM-002', tests: 'TDS', referenceNo: 'REF-PH-PM-002', limitRange: '0 - 2000', min: null, max: 2000, target: null, limitType: 'Max Only', mandatory: true },
    ],
    parameterCount: 2,
  },
  {
    id: "SPEC-W-003",
    code: "SPEC-W-003",
    name: "Industrial Waste Water 2",
    productName: "Industrial Waste Water 2",
    status: "Draft",
    category: "Water",
    issuanceDate: "2024-05-01",
    defaultPrice: 480,
    parameters: [
      { parameterId: 'PM-001', name: 'pH', method: 'Electrometric', unit: 'pH', sopCode: 'SOP-PM-001', tests: 'pH', referenceNo: 'REF-CH-PM-001', limitRange: '5.5 - 9.5', min: 5.5, max: 9.5, target: 7.0, limitType: 'Range', mandatory: true },
      { parameterId: 'PM-002', name: 'TDS', method: 'Gravimetric', unit: 'mg/L', sopCode: 'SOP-PM-002', tests: 'TDS', referenceNo: 'REF-PH-PM-002', limitRange: '0 - 2000', min: null, max: 2000, target: null, limitType: 'Max Only', mandatory: true },
    ],
    parameterCount: 2,
  }
];

export const testMasterData: TestMaster[] = [
  {
    id: "TM-001",
    testCode: "TC-MB-001",
    testName: "Salmonella Detection",
    testParameter: "Salmonella spp",
    methodType: "Membrane Filtration",
    methodReference: "ISO 6579-1",
    sampleType: "Raw Meat",
    referenceNo: "REF-2024-001",
    sopCode: "SOP-MB-001",
    warehouseItems: "Peptone Water, XLD Agar",
    specificationId: "SPEC-DW-001",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-1",
        name: "Salmonella spp",
        methodReference: "ISO 6579-1",
        limitRange: "Absent",
        limitType: "Pass / Fail",
      },
    ]),
  },
  {
    id: "TM-002",
    testCode: "TC-MB-002",
    testName: "Total Coliforms",
    testParameter: "E.coli",
    methodType: "Membrane Filtration",
    methodReference: "Standard Methods 9222B",
    sampleType: "Drinking Water",
    referenceNo: "REF-2024-002",
    sopCode: "SOP-MB-002",
    warehouseItems: "m-Endo Agar",
    specificationId: "SPEC-DW-001",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-2",
        name: "E.coli",
        methodReference: "Standard Methods 9222B",
        limitRange: "0",
        limitType: "Max Only",
      },
    ]),
  },
  {
    id: "TM-003",
    testCode: "TC-CH-003",
    testName: "pH Measurement",
    testParameter: "pH",
    methodType: "Electrometric",
    methodReference: "APHA 4500-H+",
    sampleType: "Water",
    referenceNo: "REF-2024-003",
    sopCode: "SOP-CH-003",
    warehouseItems: "pH Buffer Solutions (4, 7, 10)",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-3",
        name: "pH",
        methodReference: "APHA 4500-H+",
        limitRange: "6.5 - 8.5",
        limitType: "Range",
        unit: "pH",
      },
    ]),
  },
  {
    id: "TM-004",
    testCode: "TC-CH-004",
    testName: "Total Dissolved Solids",
    testParameter: "TDS",
    methodType: "Gravimetric",
    methodReference: "APHA 2540 C",
    sampleType: "Water",
    referenceNo: "REF-2024-004",
    sopCode: "SOP-CH-004",
    warehouseItems: "Evaporating Dishes, Desiccator",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-4",
        name: "TDS",
        methodReference: "APHA 2540 C",
        limitRange: "0 - 2000",
        limitType: "Max Only",
        unit: "mg/L",
      },
    ]),
  },
  {
    id: "TM-005",
    testCode: "TC-CH-005",
    testName: "Chloride Analysis",
    testParameter: "Chloride",
    methodType: "Titration",
    methodReference: "APHA 4500-Cl B",
    sampleType: "Water",
    referenceNo: "REF-2024-005",
    sopCode: "SOP-CH-005",
    warehouseItems: "Silver Nitrate, Potassium Chromate Indicator",
    specificationId: "SPEC-DW-001",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-5",
        name: "Chloride",
        methodReference: "APHA 4500-Cl B",
        limitRange: "0 - 250",
        limitType: "Max Only",
        unit: "mg/L",
      },
    ]),
  },
  // -------------------------------------------------------------------------
  // The FOOD tests the seeded work orders ask for.
  //
  // `WO-2026-0001` (the chocolate sample) names seven tests, and the
  // quotation wizard's picker lists THIS collection — so a TE test that is
  // not in here cannot be found by the picker, and "New from TE" seeded a
  // line the BDM could not re-pick. These seven close that gap.
  // -------------------------------------------------------------------------
  {
    id: "TM-006",
    testCode: "TC-FD-001",
    testName: "Moisture",
    testParameter: "Moisture",
    methodType: "Loss on Drying",
    methodReference: "GSO 1322:2002",
    sampleType: "Food",
    referenceNo: "REF-2024-006",
    sopCode: "SOP-FD-001",
    warehouseItems: "Drying Oven, Desiccator",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-6",
        name: "Moisture",
        methodReference: "GSO 1322:2002",
        limitRange: "5 - 14",
        limitType: "Range",
        unit: "%",
      },
    ]),
  },
  {
    id: "TM-007",
    testCode: "TC-FD-002",
    testName: "Total Fat",
    testParameter: "Total Fat",
    methodType: "Soxhlet Extraction",
    methodReference: "GSO 1322:2002",
    sampleType: "Food",
    referenceNo: "REF-2024-007",
    sopCode: "SOP-FD-002",
    warehouseItems: "Soxhlet Extractor, Petroleum Ether",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-7",
        name: "Total Fat",
        methodReference: "GSO 1322:2002",
        limitRange: "10 - 55",
        limitType: "Range",
        unit: "%",
      },
    ]),
  },
  {
    id: "TM-008",
    testCode: "TC-FD-003",
    testName: "Sugar (Sucrose)",
    testParameter: "Sugar (Sucrose)",
    methodType: "Polarimetry",
    methodReference: "GSO 1322:2002",
    sampleType: "Food",
    referenceNo: "REF-2024-008",
    sopCode: "SOP-FD-003",
    warehouseItems: "Polarimeter",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-8",
        name: "Sugar (Sucrose)",
        methodReference: "GSO 1322:2002",
        limitRange: "0 - 70",
        limitType: "Range",
        unit: "%",
      },
    ]),
  },
  {
    id: "TM-009",
    testCode: "TC-FD-004",
    testName: "Total Ash",
    testParameter: "Total Ash",
    methodType: "Muffle Furnace",
    methodReference: "GSO 1322:2002",
    sampleType: "Food",
    referenceNo: "REF-2024-009",
    sopCode: "SOP-FD-004",
    warehouseItems: "Muffle Furnace, Crucibles",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-9",
        name: "Total Ash",
        methodReference: "GSO 1322:2002",
        limitRange: "0 - 5",
        limitType: "Max Only",
        unit: "%",
      },
    ]),
  },
  {
    id: "TM-010",
    testCode: "TC-FD-005",
    testName: "Milk Protein",
    testParameter: "Milk Protein",
    methodType: "Kjeldahl",
    methodReference: "GSO 1322:2002",
    sampleType: "Food",
    referenceNo: "REF-2024-010",
    sopCode: "SOP-FD-005",
    warehouseItems: "Kjeldahl Apparatus",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-10",
        name: "Milk Protein",
        methodReference: "GSO 1322:2002",
        limitRange: "0 - 12",
        limitType: "Max Only",
        unit: "%",
      },
    ]),
  },
  {
    id: "TM-011",
    testCode: "TC-FD-006",
    testName: "Cocoa Butter",
    testParameter: "Cocoa Butter",
    methodType: "Knorr Filter Tube",
    methodReference: "GSO 1322:2002",
    sampleType: "Food",
    referenceNo: "REF-2024-011",
    sopCode: "SOP-FD-006",
    warehouseItems: "Knorr Filter Tubes, Bell Jar",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-11",
        name: "Cocoa Butter",
        methodReference: "GSO 1322:2002",
        limitRange: "10 - 55",
        limitType: "Range",
        unit: "%",
      },
    ]),
  },
  {
    id: "TM-012",
    testCode: "TC-FD-007",
    testName: "Fat-Free Cocoa Solids",
    testParameter: "Fat-Free Cocoa Solids",
    methodType: "Air-Oven Drying",
    methodReference: "GSO 1322:2002",
    sampleType: "Food",
    referenceNo: "REF-2024-012",
    sopCode: "SOP-FD-007",
    warehouseItems: "Electric Air Oven",
    specificationId: "SPEC-W-002",
    parameterDetails: JSON.stringify([
      {
        id: "TPR-12",
        name: "Fat-Free Cocoa Solids",
        methodReference: "GSO 1322:2002",
        limitRange: "0 - 50",
        limitType: "Max Only",
        unit: "%",
      },
    ]),
  },
];

