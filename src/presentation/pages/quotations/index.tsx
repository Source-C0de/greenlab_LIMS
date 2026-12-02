/**
 * Quotation list page.
 *
 * Reads every quotation — issued and draft — through the
 * `QuotationRepository` port, so the page behaves identically in mock mode
 * and API mode.
 *
 * A DRAFT IS A SERVER RECORD. It used to be a localStorage entry merged
 * with the issued array at render time; now the server holds both, so this
 * page has one query and no merge step. The `isDraft` flag still drives
 * the routing (a draft opens in the wizard, an issued one opens in the
 * detail view) and the delete button, but it now derives from
 * `status === "draft"`.
 */

import { useEffect, useMemo, useState } from "react";
import { useLocation, Link } from "wouter";
import { Plus, Eye, Pencil, Trash2, FileText, ClipboardList } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Badge } from "@/shared/ui/badge";
import { Card, CardContent } from "@/shared/ui/card";
import { DataTable } from "@/presentation/components/shared/DataTable";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useAuth } from "@/presentation/providers/AuthContext";
import { SAR } from "@/infrastructure/domain-support/quotation-utils";
import { quotationNumber, QUOTATION_STATUS_LABELS } from "@/domain/quotation/model";
import type { Quotation, QuotationStatus } from "@/domain/quotation/model";
import { container } from "@/infrastructure/di/container";
import { useQuotations } from "@/presentation/hooks/quotations/useQuotations";
import { CreateQuotationFromTeDialog } from "@/presentation/components/features/quotations/CreateQuotationFromTeDialog";
import { toast } from "sonner";

const STATUS_VARIANT: Record<QuotationStatus, "default" | "secondary" | "outline" | "destructive"> = {
  draft: "outline",
  issued: "default",
  expired: "destructive",
  superseded: "secondary",
  reissued: "secondary",
  rejected: "destructive",
};

/**
 * The status filter buttons.
 *
 * DERIVED from the labels map rather than written out: the map is a
 * `Record<QuotationStatus, …>`, so it carries every status exactly once.
 * A hand-written list is a fourth copy of the union, and the copy that
 * goes stale — a new status reaches the map and the badges but never
 * reaches the filter.
 */
const FILTER_STATUSES: readonly (QuotationStatus | "all")[] = [
  "all",
  ...(Object.keys(QUOTATION_STATUS_LABELS) as QuotationStatus[]),
];

const LABELS = {
  title:    { en: "Quotations",            ar: "عروض الأسعار" } as const,
  subtitle: { en: "Manage pre-sale price quotes issued to clients.",
               ar: "إدارة عروض الأسعار المُصدرة للعملاء." } as const,
  newBtn:   { en: "New Quotation",         ar: "عرض سعر جديد" } as const,
  empty:    { en: "No quotations yet. Create your first one to get started.",
              ar: "لا توجد عروض أسعار بعد. أنشئ عرضك الأول للبدء." } as const,
  view:     { en: "View",                  ar: "عرض" } as const,
  edit:     { en: "Edit",                  ar: "تعديل" } as const,
  delete:   { en: "Delete",                ar: "حذف" } as const,
  colId:    { en: "ID",                     ar: "المعرّف" } as const,
  colClient:{ en: "Client",                ar: "العميل" } as const,
  colItems: { en: "Items",                 ar: "العناصر" } as const,
  colTotal: { en: "Total",                 ar: "الإجمالي" } as const,
  colStatus:{ en: "Status",                ar: "الحالة" } as const,
  colDate:  { en: "Issue date",            ar: "تاريخ الإصدار" } as const,
  colValid: { en: "Valid until",           ar: "صالح حتى" } as const,
  deleted:  { en: "Draft deleted.",        ar: "تم حذف المسودة." } as const,
  deleteFailed: { en: "Could not delete the draft.",
                  ar: "تعذّر حذف المسودة." } as const,
};

interface Row {
  /**
   * The DISPLAY id — the organised number shown in the table.
   * `QUO-YYYY-NNNN` for issued, `QUO-YYYY-DNNNN` for drafts.
   */
  id: string;
  raw: Quotation;        // source record
  isDraft: boolean;
}

export default function QuotationsList() {
  const { language } = useAppContext();
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const isRtl = language === "ar";
  const pick = <T extends { en: string; ar: string }>(l: T) => (isRtl ? l.ar : l.en);

  const [statusFilter, setStatusFilter] = useState<QuotationStatus | "all">("all");
  const [isFromTeOpen, setIsFromTeOpen] = useState(false);

  // The status filter is a SERVER-side filter — the backend owns the
  // `status` query param. In mock mode the adapter applies the same
  // predicate in memory, so the two modes agree.
  const { quotations, loading, error, reload } = useQuotations(
    statusFilter === "all" ? {} : { status: statusFilter },
  );

  // Re-read the list when the tab regains focus — a draft created in the
  // wizard in another tab must show up here.
  useEffect(() => {
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  const rows = useMemo<Row[]>(
    () =>
      quotations.map((q) => ({
        // `quotationNumber` is the ONE place the `id ?? draftNumber` rule is
        // written down — the internal uid never reaches the screen.
        id: quotationNumber(q),
        raw: q,
        isDraft: q.status === "draft",
      })),
    [quotations],
  );

  const handleDelete = async (r: Row) => {
    if (!r.isDraft) return;
    const result = await container.quotations.remove(r.id);
    if (!result.ok) {
      toast.error(pick(LABELS.deleteFailed));
      return;
    }
    toast.success(pick(LABELS.deleted));
    await reload();
  };

  const columns = useMemo(
    () => [
      {
        key: "id",
        header: pick(LABELS.colId),
        render: (r: Row) =>
          r.isDraft ? (
            <Link
              href={`/quotations/new?draft=${encodeURIComponent(r.id)}`}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="font-mono text-sm text-primary hover:underline">
                {r.id}
              </span>
            </Link>
          ) : (
            <Link
              href={`/quotations/${encodeURIComponent(r.id)}`}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="font-mono text-sm font-semibold hover:underline">
                {r.id}
              </span>
            </Link>
          ),
      },
      {
        key: "client",
        header: pick(LABELS.colClient),
        render: (r: Row) => (
          <div className="min-w-0">
            <div className="font-medium truncate">
              {isRtl && r.raw.clientSnapshot.nameAr
                ? r.raw.clientSnapshot.nameAr
                : r.raw.clientSnapshot.nameEn || "—"}
            </div>
            {r.raw.clientSnapshot.vatNo && (
              <div className="text-xs text-muted-foreground font-mono">
                {r.raw.clientSnapshot.vatNo}
              </div>
            )}
          </div>
        ),
      },
      {
        key: "items",
        header: pick(LABELS.colItems),
        render: (r: Row) => r.raw.lineItems.length,
      },
      {
        key: "total",
        header: pick(LABELS.colTotal),
        render: (r: Row) => <span className="font-mono">{SAR(r.raw.total)}</span>,
      },
      {
        key: "status",
        header: pick(LABELS.colStatus),
        render: (r: Row) => (
          <Badge variant={STATUS_VARIANT[r.raw.status]}>
            {pick(QUOTATION_STATUS_LABELS[r.raw.status])}
          </Badge>
        ),
      },
      {
        key: "issueDate",
        header: pick(LABELS.colDate),
        render: (r: Row) => <span className="font-mono text-xs">{r.raw.issueDate}</span>,
      },
      {
        key: "validUntil",
        header: pick(LABELS.colValid),
        render: (r: Row) => <span className="font-mono text-xs">{r.raw.validUntil}</span>,
      },
      {
        key: "actions",
        header: "",
        render: (r: Row) => (
          <div className="flex items-center justify-end gap-1">
            {r.isDraft ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/quotations/new?draft=${encodeURIComponent(r.id)}`);
                }}
                aria-label={pick(LABELS.edit)}
                title={pick(LABELS.edit)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/quotations/${encodeURIComponent(r.id)}`);
                }}
                aria-label={pick(LABELS.view)}
                title={pick(LABELS.view)}
              >
                <Eye className="h-4 w-4" />
              </Button>
            )}
            {r.isDraft && (
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => {
                  // The whole row is clickable (it navigates to the draft),
                  // so without this the click bubbles to the row and the
                  // browser lands on /quotations/new?draft=... instead of
                  // staying on the list.
                  e.stopPropagation();
                  void handleDelete(r);
                }}
                aria-label={pick(LABELS.delete)}
                title={pick(LABELS.delete)}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            )}
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isRtl, user?.username, navigate, rows],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{pick(LABELS.title)}</h1>
          <p className="text-muted-foreground mt-1">{pick(LABELS.subtitle)}</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <Button
            variant="outline"
            onClick={() => setIsFromTeOpen(true)}
            title={
              isRtl
                ? "إنشاء عرض سعر من تقييم فني معتمد"
                : "Create quotation from an approved Technical Evaluation"
            }
          >
            <ClipboardList className="h-4 w-4 me-2" />
            {isRtl ? "جديد من تقييم فني" : "New from TE"}
          </Button>
          <Button onClick={() => navigate("/quotations/new")}>
            <Plus className="h-4 w-4 me-2" />
            {pick(LABELS.newBtn)}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTER_STATUSES.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={statusFilter === s ? "default" : "outline"}
            onClick={() => setStatusFilter(s)}
          >
            {s === "all" ? (isRtl ? "الكل" : "All") : pick(QUOTATION_STATUS_LABELS[s])}
          </Button>
        ))}
      </div>

      {error ? (
        <Card>
          <CardContent className="p-12 text-center">
            <FileText className="h-12 w-12 mx-auto mb-4 text-destructive" />
            <p className="text-muted-foreground">{error}</p>
          </CardContent>
        </Card>
      ) : loading && rows.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <p className="text-muted-foreground">
              {isRtl ? "جارٍ التحميل…" : "Loading…"}
            </p>
          </CardContent>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <FileText className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <p className="text-muted-foreground">{pick(LABELS.empty)}</p>
            <Button className="mt-4" onClick={() => navigate("/quotations/new")}>
              <Plus className="h-4 w-4 me-2" />
              {pick(LABELS.newBtn)}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <DataTable<Row>
          data={rows}
          columns={columns}
          searchKey="id"
          searchPlaceholder={isRtl ? "البحث بالمعرّف…" : "Search by ID…"}
          onRowClick={(r) =>
            r.isDraft
              ? navigate(`/quotations/new?draft=${encodeURIComponent(r.id)}`)
              : navigate(`/quotations/${encodeURIComponent(r.id)}`)
          }
        />
      )}

      <CreateQuotationFromTeDialog
        isOpen={isFromTeOpen}
        onClose={() => setIsFromTeOpen(false)}
        onPick={(wo) => {
          setIsFromTeOpen(false);
          navigate(
            `/quotations/new?fromTe=${encodeURIComponent(wo.id)}`,
          );
        }}
      />
    </div>
  );
}
