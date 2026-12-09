import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { StatusBadge } from "@/presentation/components/shared/StatusBadge";
import { container } from "@/infrastructure/di/container";
import type { Page } from "@/domain/shared/pagination";
import { MAX_PAGE_LIMIT } from "@/domain/shared/pagination";
import type { ReceivingSample } from "@/domain/sample/ports";
import {
  SAMPLE_STATUSES,
  SAMPLE_STATUS_LABELS,
} from "@/domain/sample/model";
import { Button } from "@/shared/ui/button";
import {
  Download,
  Loader2,
  FileText,
  Search,
  FileSpreadsheet,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Input } from "@/shared/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { Card, CardContent } from "@/shared/ui/card";
import { toast } from "sonner";
import { Badge } from "@/shared/ui/badge";

import { useClients } from "@/presentation/hooks/useClients";
import { EMPTY_CELL_CLASS } from "@/shared/lib/utils";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
type PageSize = (typeof PAGE_SIZE_OPTIONS)[number];

/**
 * The date stamped onto the export filename — the day the export ran.
 *
 * It used to be a hard-coded "anchor" so the demo download always had the
 * same name. Now that the list holds real samples, the filename should say
 * when it was produced.
 */
const EXPORT_DATE = new Date().toISOString().slice(0, 10);

/**
 * The samples list.
 *
 * ## IT READS THE RECEPTION PORT, NOT THE LAB-WORKFLOW ONE
 *
 * This page used to read `container.samples` — the wide lab-workflow port,
 * whose `Sample` carries `tests[]` and `assignedAnalyst` and which is still
 * served by the in-memory mock. The backend's `samples` table carries none of
 * those, and the table this page renders never displayed either of them.
 *
 * So the page now reads `container.sampleReceiving` — the NARROWER port that
 * the backend actually serves, and which already has both a mock adapter and
 * an HTTP one behind the DI container's `API_ENABLED` switch. In API mode
 * these are the real samples; in mock mode they are the seeded corpus. The
 * page does not branch on the mode itself.
 *
 * The gain is four fields the mock-only page could not show: the sample type,
 * the product, the batch number and the reference number.
 */
export default function SamplesList() {
  const { language } = useAppContext();
  const isRtl = language === "ar";

  // The server-resolved permission set (ADR 0011). Role slugs are
  // tenant-defined, so the UI must gate on CAPABILITIES: `scope.own_client`
  // marks a portal-scoped user who sees only their own client's samples.
  const permissions = usePermissions();
  const isOwnClientScope = permissions.has("scope.own_client");

  // Clients come from the `ClientRepository` port rather than the raw fixture.
  // Loaded once into component state because `ClientRepository` is async while
  // the client `<Select>` dropdowns, the filter-chip label and the client
  // column all need synchronous access. Client data is reference data and does
  // not change at runtime.
  const { clients } = useClients(MAX_PAGE_LIMIT);

  // Filters — a single search + status + client + date range.
  const [search, setSearch] = useState("");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Pagination.
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);

  // The client display name for a client id. The wire carries `client_id`
  // but no name, so the list resolves it against the loaded directory — the
  // same way the reception desk does.
  const clientNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of clients) {
      map.set(c.id, language === "ar" ? c.nameAr : c.nameEn);
    }
    return map;
  }, [clients, language]);

  const resolveClientName = useMemo(
    () => (sample: ReceivingSample) =>
      sample.clientName ||
      clientNameById.get(sample.clientId) ||
      "—",
    [clientNameById],
  );

  // The status options come from the DOMAIN, not from the rows on screen.
  //
  // `GET /samples` parses the `status` filter against the backend's closed
  // `SampleStatus` enum, so the options must be exactly those six values.
  // Deriving them from the visible rows would offer only the statuses the
  // user is already looking at, which makes the dropdown useless for
  // broadening a search.
  const statusOptions = useMemo(
    () =>
      SAMPLE_STATUSES.map((value) => ({
        value,
        label: isRtl
          ? SAMPLE_STATUS_LABELS[value].ar
          : SAMPLE_STATUS_LABELS[value].en,
      })),
    [isRtl],
  );

  // Active filter chips + derived hasActiveFilters flag.
  const activeFilters = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (search) chips.push({
      key: "search",
      label: `${isRtl ? "بحث" : "Search"}: "${search}"`,
      clear: () => setSearch(""),
    });
    if (customerFilter !== "all") {
      const c = clients.find((x) => x.id === customerFilter);
      chips.push({
        key: "customer",
        label: `${isRtl ? "العميل" : "Client"}: ${
          c ? (language === "ar" ? c.nameAr : c.nameEn) : customerFilter
        }`,
        clear: () => setCustomerFilter("all"),
      });
    }
    if (statusFilter !== "all") {
      chips.push({
        key: "status",
        label: `${isRtl ? "الحالة" : "Status"}: ${
          statusOptions.find((s) => s.value === statusFilter)?.label ??
          statusFilter
        }`,
        clear: () => setStatusFilter("all"),
      });
    }
    if (fromDate) chips.push({
      key: "from",
      label: `${isRtl ? "من" : "From"}: ${fromDate}`,
      clear: () => setFromDate(""),
    });
    if (toDate) chips.push({
      key: "to",
      label: `${isRtl ? "إلى" : "To"}: ${toDate}`,
      clear: () => setToDate(""),
    });
    return chips;
  }, [
    search,
    customerFilter,
    statusFilter,
    fromDate,
    toDate,
    isRtl,
    language,
    clients,
    statusOptions,
  ]);

  const hasActiveFilters = activeFilters.length > 0;

  // -------------------------------------------------------------------
  // Filtering + pagination go through the `SampleReceivingRepository` port.
  //
  // The page states WHAT it wants and the adapter decides HOW — `list()`
  // filters and returns a `Page<ReceivingSample>`. In API mode that is a
  // server-filtered page; in mock mode it is an in-process filter over the
  // seeded corpus. The identical call works in both.
  //
  // The search term is NOT part of the query: `GET /samples` has no
  // free-text parameter. The text filter below narrows the rows this page
  // already holds.
  //
  // `allMatches` is retained deliberately: the CSV/Excel exports need every
  // matching row, not just the current page.
  // -------------------------------------------------------------------
  const query = useMemo(
    () => ({
      clientId: customerFilter === "all" ? undefined : customerFilter,
      status: statusFilter === "all" ? undefined : statusFilter,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }),
    [customerFilter, statusFilter, fromDate, toDate, pageSize, page],
  );

  const [pageResult, setPageResult] = useState<Page<ReceivingSample>>({
    items: [],
    total: 0,
    limit: pageSize,
    offset: 0,
  });

  useEffect(() => {
    let cancelled = false;
    void container.sampleReceiving.list(query).then((result) => {
      if (cancelled) return;
      if (result.ok) setPageResult(result.value);
      else setPageResult({ items: [], total: 0, limit: query.limit, offset: query.offset });
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  // `allMatches` = EVERY row matching the filters, ignoring pagination. The
  // CSV and Excel exports both iterate it, so a page-sized slice would
  // silently export only what happens to be on screen.
  //
  // CAPPED AT `MAX_PAGE_LIMIT` (200), which is also the backend's ceiling on
  // `limit`. A corpus larger than that needs its own export endpoint.
  const [allMatches, setAllMatches] = useState<ReceivingSample[]>([]);

  useEffect(() => {
    let cancelled = false;
    void container.sampleReceiving
      .list({
        clientId: customerFilter === "all" ? undefined : customerFilter,
        status: statusFilter === "all" ? undefined : statusFilter,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        limit: MAX_PAGE_LIMIT,
      })
      .then((result) => {
        if (cancelled) return;
        setAllMatches(result.ok ? ([...result.value.items] as ReceivingSample[]) : []);
      });
    return () => {
      cancelled = true;
    };
  }, [customerFilter, statusFilter, fromDate, toDate]);

  const filtered = allMatches;

  const totalRows = pageResult.total;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalRows);
  const pageRows = pageResult.items as ReceivingSample[];

  // The text filter narrows the rows THIS PAGE holds — the backend cannot
  // filter by free text. The placeholder says so, so the scope is not a
  // surprise. The pagination totals still describe the server's page.
  const visibleRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return pageRows;
    return pageRows.filter((s) =>
      `${s.id} ${resolveClientName(s)} ${s.productName} ${s.batchNo} ${s.referenceNo}`
        .toLowerCase()
        .includes(needle),
    );
  }, [search, pageRows, resolveClientName]);

  // Reset page whenever filters change so the user is never stranded on a
  // now-empty page.
  useEffect(() => {
    setPage(1);
  }, [customerFilter, statusFilter, fromDate, toDate, pageSize]);

  // -------------------------------------------------------------------
  // Export helpers — CSV + Excel + a print shortcut.
  // -------------------------------------------------------------------
  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const exportHeaders = useMemo(
    () => [
      "Sample ID",
      "Client",
      "Sample Type",
      "Product",
      "Batch",
      "Reference",
      "Status",
      "Priority",
      "Received Date",
    ],
    [],
  );

  /** The row as the export writes it — the same shape for CSV and Excel. */
  const exportRow = (s: ReceivingSample) => [
    s.id,
    resolveClientName(s),
    s.sampleTypeName,
    s.productName,
    s.batchNo,
    s.referenceNo,
    s.status,
    s.priority,
    s.receivedDate,
  ];

  function exportCsv() {
    const esc = (v: string) => `"${(v ?? "").toString().replace(/"/g, '""')}"`;
    const body = filtered.map((s) => exportRow(s).map(esc).join(","));
    const csv = [exportHeaders.map(esc).join(","), ...body].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerDownload(blob, `samples_export_${EXPORT_DATE}.csv`);
    toast.success("Samples exported to CSV");
  }

  function exportExcel() {
    const esc = (v: string | number) =>
      `<td>${(v ?? "")
        .toString()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")}</td>`;
    const body = filtered
      .map((s) => `<tr>${exportRow(s).map(esc).join("")}</tr>`)
      .join("");
    const html = `<html><head><meta charset="utf-8"></head><body><table border="1"><thead><tr>${exportHeaders
      .map((h) => `<th>${h}</th>`)
      .join("")}</tr></thead><tbody>${body}</tbody></table></body></html>`;
    const blob = new Blob([html], { type: "application/vnd.ms-excel" });
    triggerDownload(blob, `samples_export_${EXPORT_DATE}.xls`);
    toast.success("Samples exported to Excel");
  }

  function clearAllFilters() {
    setSearch("");
    setCustomerFilter("all");
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  // Build a compact page list: 1 ... (n-1) n (n+1) ... total
  function buildPageList(): (number | "ellipsis")[] {
    const total = totalPages;
    const current = safePage;
    if (total <= 7) {
      const out: (number | "ellipsis")[] = [];
      for (let i = 1; i <= total; i++) out.push(i);
      return out;
    }
    const window = new Set<number>([1, total, current, current - 1, current + 1]);
    const sorted = [...window].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
    const pages: (number | "ellipsis")[] = [];
    let prev = 0;
    for (const n of sorted) {
      if (prev && n - prev > 1) pages.push("ellipsis");
      pages.push(n);
      prev = n;
    }
    return pages;
  }
  const pageList = buildPageList();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {isOwnClientScope
              ? isRtl
                ? "عيناتي"
                : "My Samples"
              : isRtl
                ? "إدارة العينات"
                : "Samples Management"}
          </h1>
          <p className="text-muted-foreground mt-1">
            {isOwnClientScope
              ? isRtl
                ? "تتبع عيناتك ونتائج الفحوصات الخاصة بك"
                : "Track your laboratory samples and test results"
              : isRtl
                ? "إدارة وتتبع جميع عينات المختبر"
                : "Manage and track all laboratory samples"}
          </p>
        </div>

        {/* Registration happens at the RECEPTION DESK.
            This page used to carry its own "New Sample" dialog, but it
            posted a payload the backend cannot accept — the server requires
            the reception fields (reference no., product, quantity, storage
            condition, batch no.) and allocates the sample number itself. The
            reception desk already implements that form correctly, so the CTA
            points there rather than duplicating a broken one. */}
        <Button asChild>
          <Link href="/samples/receiving">
            <FileText className="mr-2 h-4 w-4" />
            {isRtl ? "تسجيل عينة في الاستقبال" : "Register Sample at Reception"}
          </Link>
        </Button>
      </div>

      {/* Filter bar — single horizontal row that wraps on small screens */}
      <Card className="border-border/70">
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-end gap-3">
            {/* Search — narrows the rows on this page only, because the
                backend has no free-text filter. */}
            <div className="space-y-1.5 flex-1 min-w-[220px]">
              <label className="text-xs font-medium text-muted-foreground">
                {isRtl ? "بحث" : "Search"}
              </label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground rtl:left-auto rtl:right-2.5" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    isRtl
                      ? "ابحث في هذه الصفحة..."
                      : "Search this page..."
                  }
                  className="pl-8 rtl:pl-3 rtl:pr-8"
                />
              </div>
            </div>

            {/* Client */}
            <div className="space-y-1.5 min-w-[160px]">
              <label className="text-xs font-medium text-muted-foreground">
                {isRtl ? "العميل" : "Client"}
              </label>
              <Select
                value={customerFilter}
                onValueChange={setCustomerFilter}
              >
                <SelectTrigger>
                  <SelectValue placeholder={isRtl ? "الكل" : "All"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {isRtl ? "الكل" : "All clients"}
                  </SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {language === "ar" ? c.nameAr : c.nameEn}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Status */}
            <div className="space-y-1.5 min-w-[160px]">
              <label className="text-xs font-medium text-muted-foreground">
                {isRtl ? "الحالة" : "Status"}
              </label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue placeholder={isRtl ? "الكل" : "All"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {isRtl ? "كل الحالات" : "All statuses"}
                  </SelectItem>
                  {statusOptions.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Date range (from) */}
            <div className="space-y-1.5 min-w-[150px]">
              <label className="text-xs font-medium text-muted-foreground">
                {isRtl ? "من تاريخ" : "From"}
              </label>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>

            {/* Date range (to) */}
            <div className="space-y-1.5 min-w-[150px]">
              <label className="text-xs font-medium text-muted-foreground">
                {isRtl ? "إلى تاريخ" : "To"}
              </label>
              <Input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
          </div>

          {/* Active filter chips */}
          {hasActiveFilters && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {isRtl ? "فلاتر نشطة:" : "Active filters:"}
              </span>
              {activeFilters.map((chip) => (
                <Badge
                  key={chip.key}
                  variant="secondary"
                  className="gap-1 cursor-pointer hover:bg-secondary/70"
                  onClick={chip.clear}
                >
                  {chip.label}
                  <X className="h-3 w-3" />
                </Badge>
              ))}
              <Button
                variant="ghost"
                size="sm"
                onClick={clearAllFilters}
                className="h-6 px-2 text-xs"
              >
                {isRtl ? "مسح الكل" : "Clear all"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Results */}
      <Card>
        {/* Toolbar — title + page-size + exports */}
        <div className="flex flex-col gap-3 px-4 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold">
              {isRtl ? "قائمة العينات" : "Samples"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {totalRows === 0
                ? isRtl
                  ? "لا توجد نتائج"
                  : "No samples match the selected filters."
                : `${startIdx + 1}–${endIdx} ${isRtl ? "من" : "of"} ${totalRows} ${isRtl ? "سجل" : "samples"}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">
                {isRtl ? "صفحة" : "Rows"}
              </span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => setPageSize(Number(v) as PageSize)}
              >
                <SelectTrigger className="w-[84px] h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download className="h-4 w-4 mr-1" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel}>
              <FileSpreadsheet className="h-4 w-4 mr-1" /> Excel
            </Button>
          </div>
        </div>

        <CardContent className="pt-4">
          <div className="rounded-md border bg-card overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{isRtl ? "رقم العينة" : "Sample#"}</TableHead>
                  <TableHead>{isRtl ? "العميل" : "Client"}</TableHead>
                  <TableHead>{isRtl ? "نوع العينة" : "Sample Type"}</TableHead>
                  <TableHead>{isRtl ? "المنتج" : "Product"}</TableHead>
                  <TableHead>{isRtl ? "الدفعة" : "Batch"}</TableHead>
                  <TableHead>{isRtl ? "الحالة" : "Status"}</TableHead>
                  <TableHead>{isRtl ? "الأولوية" : "Priority"}</TableHead>
                  <TableHead className="w-[120px] text-right">
                    {isRtl ? "إجراء" : "Action"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className={EMPTY_CELL_CLASS}
                    >
                      {isRtl
                        ? "لا توجد عينات تطابق الفلاتر المحددة."
                        : "No samples match the selected filters."}
                    </TableCell>
                  </TableRow>
                ) : (
                  visibleRows.map((s) => (
                    <TableRow key={s.id} className="align-top">
                      <TableCell className="font-mono font-medium text-primary whitespace-nowrap">
                        <Link
                          href={`/samples/${s.id}`}
                          className="hover:underline underline-offset-2"
                        >
                          {s.id}
                        </Link>
                      </TableCell>
                      <TableCell>{resolveClientName(s)}</TableCell>
                      <TableCell>{s.sampleTypeName || "—"}</TableCell>
                      <TableCell className="max-w-[220px]">
                        <span className="text-sm text-muted-foreground line-clamp-2">
                          {s.productName}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-sm">
                        {s.batchNo || "—"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={s.status} />
                      </TableCell>
                      <TableCell>
                        <span
                          className={
                            s.priority === "Urgent"
                              ? "text-rose-600 font-semibold"
                              : s.priority === "High"
                                ? "text-amber-600 font-semibold"
                                : "text-muted-foreground"
                          }
                        >
                          {s.priority}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          {/* The drill-down is the SAMPLE DETAIL PAGE — the
                              "test page" with the Tests / Sample Information
                              / Attachments / Audit Trail tabs. It reads the
                              receiving port for the real fields, so a real
                              sample number resolves. */}
                          <Link href={`/samples/${s.id}`}>
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-7 w-7 text-sky-700 border-sky-200 hover:bg-sky-50"
                              title={isRtl ? "عرض" : "View"}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
            <div className="text-sm text-muted-foreground tabular-nums">
              {totalRows === 0
                ? isRtl
                  ? "لا توجد سجلات"
                  : "No entries"
                : `${startIdx + 1}–${endIdx} ${isRtl ? "من" : "of"} ${totalRows}`}
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={() => setPage(1)}
                disabled={safePage === 1}
                title={isRtl ? "الأولى" : "First"}
              >
                <ChevronsLeft className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage === 1}
                title={isRtl ? "السابق" : "Previous"}
              >
                <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
              </Button>

              <div className="hidden sm:flex items-center gap-1 mx-1">
                {pageList.map((p, i) =>
                  p === "ellipsis" ? (
                    <span
                      key={`e-${i}`}
                      className="px-2 text-sm text-muted-foreground select-none"
                    >
                      …
                    </span>
                  ) : (
                    <Button
                      key={p}
                      variant={p === safePage ? "default" : "outline"}
                      size="icon"
                      className="h-8 w-8 tabular-nums"
                      onClick={() => setPage(p)}
                      aria-current={p === safePage ? "page" : undefined}
                    >
                      {p}
                    </Button>
                  ),
                )}
              </div>

              <span className="sm:hidden px-2 text-sm tabular-nums text-muted-foreground">
                {safePage} / {totalPages}
              </span>

              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage === totalPages}
                title={isRtl ? "التالي" : "Next"}
              >
                <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={() => setPage(totalPages)}
                disabled={safePage === totalPages}
                title={isRtl ? "الأخيرة" : "Last"}
              >
                <ChevronsRight className="h-4 w-4 rtl:rotate-180" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
