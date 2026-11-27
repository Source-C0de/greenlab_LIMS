/**
 * Editable line-item grid for the Quotation wizard.
 *
 * Lines come from two sources:
 *   - catalog: a TEST picked from the Test List (the catalogue behind
 *     `/specifications/test-master`). The Test List has NO price, so a picked
 *     test lands at unit price 0 and the BDM types the price into the grid.
 *   - custom: typed ad-hoc by the BDM
 *
 * Below the grid: a discount row + live totals panel. Pure presentational;
 * the parent owns the Quotation state and passes it in.
 */

import { useState } from "react";
import {
  Trash2,
  BookOpen,
  FilePlus2,
  Percent,
  Coins,
  Search,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Badge } from "@/shared/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";
import { useAppContext } from "@/presentation/providers/AppContext";
import {
  computeTotals,
  formatNumber,
  localUid,
  SAR,
  VAT_RATE,
  type QuotationTotals,
} from "@/infrastructure/domain-support/quotation-utils";
import type { Quotation, QuotationLineItem } from "@/domain/quotation/model";
import type { TestPickerRow } from "@/presentation/components/features/quotations/test-picker-rows";

interface LineItemTableProps {
  quotation: Quotation;
  /**
   * The Test List rows the BDM can pick from.
   *
   * WAS `catalog: readonly Specification[]` — the picker used to list
   * SPECIFICATION documents (SPEC-DW-001, "Drinking Water Standard"), which is
   * not what a quotation line is. It now lists TESTS.
   *
   * Read-only — the table never mutates it.
   */
  testRows: readonly TestPickerRow[];
  /** The raw search text. Owned by the parent so the debounce can live there. */
  testSearch: string;
  onTestSearchChange: (next: string) => void;
  testRowsLoading: boolean;
  testRowsError: unknown;
  testRowsTotal: number;
  onTestRowsRetry: () => void;
  onChange: (next: Quotation) => void;
}

type Label = { en: string; ar: string };

const LABELS = {
  title:         { en: "Tests & line items",       ar: "الاختبارات وبنود العرض" } as Label,
  colName:       { en: "Item",                     ar: "البند" } as Label,
  colDesc:       { en: "Description / notes (optional)", ar: "الوصف / ملاحظات (اختياري)" } as Label,
  colCode:       { en: "Test code",                ar: "رمز الاختبار" } as Label,
  colSource:     { en: "Source",                   ar: "المصدر" } as Label,
  colQty:        { en: "Qty",                      ar: "الكمية" } as Label,
  colUnit:       { en: "Unit price",               ar: "سعر الوحدة" } as Label,
  colTotal:      { en: "Line total",               ar: "إجمالي البند" } as Label,
  colActions:    { en: "",                         ar: "" } as Label,
  empty:         { en: "No line items yet. Add a test from the test list or as a custom line.",
                   ar: "لا توجد بنود بعد. أضف اختبارًا من قائمة الاختبارات أو كبند مخصص." } as Label,
  addCatalog:    { en: "Add from test list",       ar: "إضافة من قائمة الاختبارات" } as Label,
  addCustom:     { en: "Add custom line",          ar: "إضافة بند مخصص" } as Label,
  remove:        { en: "Remove",                   ar: "إزالة" } as Label,
  sourceTestList:{ en: "Test list",                ar: "قائمة الاختبارات" } as Label,
  sourceCustom:  { en: "Custom",                   ar: "مخصص" } as Label,
  placeholderName:{ en: "Test name",               ar: "اسم الاختبار" } as Label,
  // Catalog picker
  catalogTitle:  { en: "Pick from the test list",  ar: "اختر من قائمة الاختبارات" } as Label,
  catalogPh:     { en: "Search tests by code, name, or reference…",
                   ar: "ابحث عن اختبار بالرمز أو الاسم أو المرجع…" } as Label,
  catalogEmpty:  { en: "No tests available.",      ar: "لا توجد اختبارات متاحة." } as Label,
  catalogNoResults: { en: "No tests match your search.",
                   ar: "لا توجد اختبارات مطابقة لبحثك." } as Label,
  catalogNoResultsHint: { en: "Try the test code (e.g. TC-MB-001), the test name, or a method reference.",
                   ar: "جرّب رمز الاختبار (مثال TC-MB-001) أو اسم الاختبار أو مرجع الطريقة." } as Label,
  catalogLoading: { en: "Loading tests…",          ar: "جارٍ تحميل الاختبارات…" } as Label,
  catalogError:  { en: "Could not load the test list.",
                   ar: "تعذّر تحميل قائمة الاختبارات." } as Label,
  catalogRetry:  { en: "Retry",                    ar: "إعادة المحاولة" } as Label,
  catalogTotal:  { en: "{n} test(s) in the catalogue", ar: "{n} اختبار في الكتالوج" } as Label,
  catalogLimit:  { en: "Showing the first {n}. Narrow your search to reach the rest.",
                   ar: "يتم عرض أول {n}. ضيّق البحث للوصول إلى الباقي." } as Label,
  catalogAdd:    { en: "Add to quotation",         ar: "إضافة للعرض" } as Label,
  catalogClose:  { en: "Close",                    ar: "إغلاق" } as Label,
  // Pricing
  catalogPriceHint: { en: "Price not set — enter the unit price.",
                   ar: "لم يتم تحديد السعر — أدخل سعر الوحدة." } as Label,
  // Discount / totals
  discount:      { en: "Discount",                 ar: "الخصم" } as Label,
  discountType:  { en: "Type",                     ar: "النوع" } as Label,
  percent:       { en: "Percent (%)",              ar: "نسبة مئوية (٪)" } as Label,
  fixed:         { en: "Fixed (SAR)",              ar: "مبلغ ثابت (ر.س)" } as Label,
  discountVal:   { en: "Value",                    ar: "القيمة" } as Label,
  subtotal:      { en: "Subtotal",                 ar: "الإجمالي الفرعي" } as Label,
  discountLine:  { en: "Discount",                 ar: "الخصم" } as Label,
  vat:           { en: `VAT (${Math.round(VAT_RATE * 100)}%)`, ar: `ضريبة القيمة المضافة (${Math.round(VAT_RATE * 100)}٪)` } as Label,
  total:         { en: "Total",                    ar: "الإجمالي" } as Label,
} as const;

/** Substitute the `{n}` placeholder in a label with a count. */
function withCount(template: string, n: number): string {
  return template.replace("{n}", String(n));
}

function lineTotal(li: QuotationLineItem): number {
  const q = Number.isFinite(li.quantity) ? li.quantity : 0;
  const p = Number.isFinite(li.unitPrice) ? li.unitPrice : 0;
  return Math.round(q * p * 100) / 100;
}

function withRecalc(items: QuotationLineItem[]): QuotationLineItem[] {
  return items.map((li) => ({ ...li, lineTotal: lineTotal(li) }));
}

export function LineItemTable({
  quotation,
  testRows,
  testSearch,
  onTestSearchChange,
  testRowsLoading,
  testRowsError,
  testRowsTotal,
  onTestRowsRetry,
  onChange,
}: LineItemTableProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const pick = (l: Label) => (isRtl ? l.ar : l.en);

  const updateLine = (id: string, patch: Partial<QuotationLineItem>) => {
    onChange({
      ...quotation,
      lineItems: withRecalc(
        quotation.lineItems.map((li) => (li.id === id ? { ...li, ...patch } : li)),
      ),
    });
  };

  const removeLine = (id: string) => {
    onChange({ ...quotation, lineItems: quotation.lineItems.filter((li) => li.id !== id) });
  };

  const addTest = (row: TestPickerRow) => {
    const next: QuotationLineItem = {
      id: localUid(),
      // `source` is a CLOSED union ("catalog" | "custom") on both the domain
      // model and the wire — there is no "test" variant. The TE-seed path
      // already labels test-name lines "catalog", so we do the same.
      source: "catalog",
      // NEVER a specification id.
      //
      //  - Mock: `TestMaster.specificationId` is a real id, but the
      //    Specification catalogue is no longer this picker's source, and
      //    writing it would imply the line is bound to a spec document it has
      //    nothing to do with.
      //  - API: `TestListItem.spec` is FREE TEXT (e.g. "Drinking Water"), not
      //    a uuid. Putting free text into a `specification_id` FK is data
      //    corruption waiting to happen.
      //
      // The backend has no quotation domain, so no FK constraint can be
      // assumed either way. `null` is the only value safe under BOTH
      // hypotheses — and it matches what the TE-seed path already persists.
      specificationId: null,
      // The test's display name — this is what prints as the line name.
      name: row.name,
      // The test's code — prints under "Product Code" in the preview. The wire
      // has no `test_code` field, and `spec_code` already round-trips, so the
      // test code rides in the existing column.
      specCode: row.code,
      // `productName` is DELIBERATELY left undefined: QuotationPreview prints
      // `li.productName || li.name`, so setting it would replace the test
      // name with the parameter in the printed document.
      description: "",
      quantity: 1,
      // The Test List has NO price field. The BDM types the price into the
      // "Unit price" input below — hence the zero-price warning.
      unitPrice: 0,
      lineTotal: 0,
    };
    onChange({ ...quotation, lineItems: [...quotation.lineItems, next] });
    // The single most likely way this feature produces a wrong quotation is a
    // line left at SAR 0, so it is announced rather than merely shown.
    toast.warning(pick(LABELS.catalogPriceHint));
  };

  const addCustom = () => {
    const next: QuotationLineItem = {
      id: localUid(),
      source: "custom",
      specificationId: null,
      name: "",
      description: "",
      quantity: 1,
      unitPrice: 0,
      lineTotal: 0,
    };
    onChange({ ...quotation, lineItems: [...quotation.lineItems, next] });
  };

  const setDiscount = (patch: Partial<Pick<Quotation, "discountType" | "discountValue">>) => {
    onChange({ ...quotation, ...patch });
  };

  const totals: QuotationTotals = computeTotals(
    quotation.lineItems,
    quotation.discountType,
    quotation.discountValue,
    quotation.vatRate,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
        <h3 className="text-lg font-semibold">{pick(LABELS.title)}</h3>
        <div className="flex gap-2">
          <CatalogPickerDialog
            rows={testRows}
            search={testSearch}
            onSearchChange={onTestSearchChange}
            loading={testRowsLoading}
            error={testRowsError}
            total={testRowsTotal}
            onRetry={onTestRowsRetry}
            onPick={addTest}
          />
          <Button variant="outline" size="sm" onClick={addCustom}>
            <FilePlus2 className="h-4 w-4 me-2" />
            {pick(LABELS.addCustom)}
          </Button>
        </div>
      </div>

      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[200px]">{pick(LABELS.colName)}</TableHead>
              <TableHead className="w-24">{pick(LABELS.colSource)}</TableHead>
              <TableHead className="w-20">{pick(LABELS.colQty)}</TableHead>
              <TableHead className="w-32">{pick(LABELS.colUnit)}</TableHead>
              <TableHead className="w-32 text-end">{pick(LABELS.colTotal)}</TableHead>
              <TableHead className="w-12">{pick(LABELS.colActions)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {quotation.lineItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-8">
                  {pick(LABELS.empty)}
                </TableCell>
              </TableRow>
            ) : (
              quotation.lineItems.map((li) => (
                <TableRow key={li.id}>
                  <TableCell className="space-y-1">
                    <Input
                      value={li.name}
                      onChange={(e) => updateLine(li.id, { name: e.target.value })}
                      placeholder={pick(LABELS.placeholderName)}
                      disabled={li.source === "catalog"}
                      className="h-8"
                    />
                    {li.specCode && (
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {pick(LABELS.colCode)}: {li.specCode}
                      </div>
                    )}
                    <Input
                      value={li.description ?? ""}
                      onChange={(e) => updateLine(li.id, { description: e.target.value })}
                      placeholder={pick(LABELS.colDesc)}
                      className="h-7 text-xs"
                    />
                  </TableCell>
                  <TableCell>
                    <Badge variant={li.source === "catalog" ? "secondary" : "outline"}>
                      {li.source === "catalog" ? pick(LABELS.sourceTestList) : pick(LABELS.sourceCustom)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      value={li.quantity}
                      onChange={(e) =>
                        updateLine(li.id, { quantity: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="h-8 text-end"
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min={0}
                      step={0.01}
                      value={li.unitPrice}
                      onChange={(e) =>
                        updateLine(li.id, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className={`h-8 text-end ${
                        li.unitPrice === 0
                          ? "border-amber-500 focus-visible:ring-amber-500/40"
                          : ""
                      }`}
                    />
                    {/* The Test List carries no price, so a picked test lands
                        at 0. An issued quotation can then read SAR 0.00 and
                        look plausible — so a zero-priced line says so. */}
                    {li.unitPrice === 0 && (
                      <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-500">
                        {pick(LABELS.catalogPriceHint)}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {formatNumber(li.lineTotal)}
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => removeLine(li.id)}
                      aria-label={pick(LABELS.remove)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Discount row + totals */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-md border p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium">{pick(LABELS.discount)}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 items-end">
            <div className="grid gap-1.5 col-span-1">
              <Label htmlFor="discount-type">{pick(LABELS.discountType)}</Label>
              <Select
                value={quotation.discountType}
                onValueChange={(v) =>
                  setDiscount({ discountType: v as Quotation["discountType"] })
                }
              >
                <SelectTrigger id="discount-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percent">
                    <span className="inline-flex items-center gap-1">
                      <Percent className="h-3 w-3" /> {pick(LABELS.percent)}
                    </span>
                  </SelectItem>
                  <SelectItem value="fixed">{pick(LABELS.fixed)}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5 col-span-2">
              <Label htmlFor="discount-value">{pick(LABELS.discountVal)}</Label>
              <Input
                id="discount-value"
                type="number"
                min={0}
                step={quotation.discountType === "percent" ? 0.5 : 0.01}
                value={quotation.discountValue}
                onChange={(e) =>
                  setDiscount({ discountValue: Math.max(0, Number(e.target.value) || 0) })
                }
                className="text-end"
              />
            </div>
          </div>
        </div>

        <div className="rounded-md border bg-muted/30 p-4 space-y-2 text-sm">
          <TotalsRow label={pick(LABELS.subtotal)} value={SAR(totals.subtotal)} />
          {totals.discountAmount > 0 && (
            <TotalsRow
              label={`- ${pick(LABELS.discountLine)}`}
              value={SAR(totals.discountAmount)}
              variant="muted"
            />
          )}
          <TotalsRow label={pick(LABELS.vat)} value={SAR(totals.vatAmount)} />
          <div className="border-t pt-2 mt-2">
            <TotalsRow
            label={pick(LABELS.total)}
            value={SAR(totals.total)}
            variant="total"
          />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A row in the totals block. `variant` picks the emphasis:
 *
 *   * `plain`  — an ordinary line (subtotal, VAT).
 *   * `muted`  — a deduction (discount), visually recessed.
 *   * `total`  — the grand total, emphasised.
 */
function TotalsRow({
  label,
  value,
  variant = "plain",
}: {
  label: string;
  value: string;
  variant?: "plain" | "muted" | "total";
}) {
  const emphasis =
    variant === "muted"
      ? "text-muted-foreground"
      : variant === "total"
        ? "font-semibold text-base"
        : "";

  return (
    <div className={`flex justify-between items-baseline ${emphasis}`}>
      <span>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Test List picker dialog
// ---------------------------------------------------------------------------

interface CatalogPickerDialogProps {
  /** The rows to list — already filtered by the parent. */
  rows: readonly TestPickerRow[];
  /** The raw search text, owned by the parent so the debounce lives there. */
  search: string;
  onSearchChange: (next: string) => void;
  loading: boolean;
  error: unknown;
  /** The catalogue's true size, which may exceed the rows shown. */
  total: number;
  onRetry: () => void;
  onPick: (row: TestPickerRow) => void;
}

function CatalogPickerDialog({
  rows,
  search,
  onSearchChange,
  loading,
  error,
  total,
  onRetry,
  onPick,
}: CatalogPickerDialogProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const pick = (l: Label) => (isRtl ? l.ar : l.en);

  const [open, setOpen] = useState(false);

  // The backend caps `limit` at 200 against a catalogue of ~660 rows, so the
  // list can be a page rather than the whole thing. Say so, rather than
  // letting the BDM assume the catalogue ends where the list does.
  const capped = total > rows.length;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <BookOpen className="h-4 w-4 me-2" />
          {pick(LABELS.addCatalog)}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{pick(LABELS.catalogTitle)}</DialogTitle>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={pick(LABELS.catalogPh)}
            className="ps-9"
          />
        </div>

        {/* Precedence: error > loading > empty > rows. */}
        {error ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm text-destructive">{pick(LABELS.catalogError)}</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              {pick(LABELS.catalogRetry)}
            </Button>
          </div>
        ) : loading ? (
          <div className="p-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {pick(LABELS.catalogLoading)}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-sm text-muted-foreground">
              {search.trim() ? pick(LABELS.catalogNoResults) : pick(LABELS.catalogEmpty)}
            </p>
            {search.trim() && (
              <p className="text-xs text-muted-foreground">
                {pick(LABELS.catalogNoResultsHint)}
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{withCount(pick(LABELS.catalogTotal), total)}</span>
              {capped && (
                <span>{withCount(pick(LABELS.catalogLimit), rows.length)}</span>
              )}
            </div>
            <div className="max-h-80 overflow-y-auto rounded-md border divide-y">
              {rows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => {
                    onPick(row);
                    setOpen(false);
                    onSearchChange("");
                  }}
                  className="w-full text-start px-4 py-3 hover:bg-muted/50 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{row.name}</div>
                    {/* The separator is built in, not hard-coded, so a row
                        with no parameter or spec tag cannot leave a dangling
                        "·" behind. In API mode the parameter IS the name, so
                        it is not repeated. */}
                    <div className="font-mono text-[11px] text-muted-foreground truncate">
                      {[
                        row.code,
                        row.parameter !== row.name ? row.parameter : "",
                        row.specTag,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  {/* The method reference and limit take the place the price
                      used to occupy — the Test List has no price. */}
                  <div className="text-end shrink-0 text-xs">
                    {row.reference && (
                      <div className="font-mono">{row.reference}</div>
                    )}
                    {row.limitRange && (
                      <div className="text-muted-foreground mt-0.5">
                        {row.limitRange}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
