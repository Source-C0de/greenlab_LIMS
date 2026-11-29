import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { toast } from "sonner";
import {
  Plus,
  Printer,
  Box,
  User,
  Calendar,
  Edit2,
  Eye,
  Thermometer,
  Hash,
  Package,
  Loader2,
  Search,
} from "lucide-react";

import { container } from "@/infrastructure/di/container";
import { listSampleTypes } from "@/infrastructure/api/clients/samplesApi";
import type { ReceivingSample } from "@/domain/sample/ports";
import { useClients } from "@/presentation/hooks/useClients";
import { useAppContext } from "@/presentation/providers/AppContext";
import { StatusBadge } from "@/presentation/components/shared/StatusBadge";
import { BarcodeMock } from "@/presentation/components/shared/BarcodeMock";

import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Textarea } from "@/shared/ui/textarea";
import { Badge } from "@/shared/ui/badge";
import { Card, CardContent } from "@/shared/ui/card";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { Separator } from "@/shared/ui/separator";

/**
 * The reception-desk form.
 *
 * EVERY field is required. The zod schema is exported so the test can assert
 * the rule directly instead of driving the form.
 *
 * The priority vocabulary is the domain's — `Normal / High / Urgent`
 * (`domain/sample/model.ts`) — not the old "Highest" label.
 *
 * The sample number is NOT a field: the server allocates it from the sample
 * type's prefix and a locked counter, so there is nothing for the
 * receptionist to type.
 *
 * THE DATES ARE REAL DATES. They were free text that accepted the literal
 * "NA", which made every date unqueryable and let a typo like "2026-13-45"
 * through. They are now `<input type="date">` values — `YYYY-MM-DD`, the
 * format the wire and the `Date` column both use.
 *
 * THE EXPIRY DATE MUST NOT PRECEDE THE MANUFACTURE DATE. That is a
 * cross-field rule, so it cannot live on a single field — it is a
 * `superRefine` over the pair. The server enforces the same rule (the
 * backend's `SampleCreate`/`SampleUpdate` validators), so the SPA's check is
 * for immediate feedback, not for safety.
 */
/**
 * A real calendar date, as `YYYY-MM-DD`.
 *
 * `z.string().min(1)` would accept "2026-13-45" — a non-empty string that is
 * not a date. The browser's `<input type="date">` cannot produce one, but the
 * schema is the contract and must not depend on the input type to stay
 * correct.
 *
 * THE PARSING IS UTC ON PURPOSE. `new Date("2026-01-01T00:00:00")` is
 * parsed in the LOCAL zone while `toISOString()` renders in UTC, so in a
 * positive-offset zone (KSA is UTC+3) the round-trip shifts the date by a
 * day. Parsing and rendering in the same zone — UTC — makes the comparison
 * exact.
 */
const isoDate = (message: string) =>
  z
    .string()
    .min(1, message)
    .refine((value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(`${value}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime())) return false;
      // Round-trip: "2026-02-30" parses to 2026-03-02, so the rendered date
      // must equal the input for the date to have really existed.
      return parsed.toISOString().slice(0, 10) === value;
    }, message);

export const receivingSchema = z
  .object({
    clientId: z.string().min(1, "Please select a customer"),
    sampleTypeId: z.string().min(1, "Please select a sample type"),
    receivingDate: isoDate("Please enter the receiving date"),
    priority: z.enum(["Normal", "High", "Urgent"], {
      required_error: "Please select a priority",
    }),
    referenceNo: z.string().min(1, "Please enter the reference number"),
    productName: z.string().min(1, "Please enter the product name"),
    productQty: z.string().min(1, "Please enter the product quantity"),
    storageCondition: z.string().min(1, "Please enter the storage condition"),
    batchNo: z.string().min(1, "Please enter the batch number"),
    mfgDate: isoDate("Please enter the manufacture date"),
    expireDate: isoDate("Please enter the expiry date"),
    description: z.string().min(1, "Please enter a description"),
  })
  .superRefine((values, ctx) => {
    // `YYYY-MM-DD` sorts lexicographically, so a plain string comparison IS
    // a date comparison — no parsing, no timezone, no off-by-one.
    if (values.mfgDate && values.expireDate && values.expireDate < values.mfgDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expireDate"],
        message: "The expiry date must be on or after the manufacture date",
      });
    }
  });

export type ReceivingFormValues = z.infer<typeof receivingSchema>;

/** One entry of the type catalogue, with the prefix that opens its number. */
interface SampleTypeOption {
  id: string;
  name: string;
  codePrefix: string | null;
}

export default function SampleReceiving() {
  const { language } = useAppContext();
  const isRtl = language === "ar";

  const { clients } = useClients();

  const [samples, setSamples] = useState<readonly ReceivingSample[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [types, setTypes] = useState<SampleTypeOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [selectedSample, setSelectedSample] =
    useState<ReceivingSample | null>(null);

  const PAGE_SIZE = 20;

  /**
   * The request generation counter.
   *
   * A stale response must never overwrite a newer one — the user can type in
   * the search box faster than the network answers. Each load bumps the
   * counter and the response only applies if it is still the latest.
   */
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setIsLoading(true);
    const result = await container.sampleReceiving.list({
      limit: PAGE_SIZE,
      offset,
      ...(search.trim() ? { search: search.trim() } : {}),
    });
    if (id !== requestId.current) return;
    if (result.ok) {
      setSamples(result.value.items);
      setTotal(result.value.total);
    } else {
      toast.error(
        isRtl ? "تعذر تحميل العينات" : "Could not load the samples",
      );
    }
    setIsLoading(false);
  }, [offset, search, isRtl]);

  useEffect(() => {
    void load();
  }, [load]);

  // The type catalogue — loaded once; it is reference data.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const wire = await listSampleTypes();
        if (cancelled) return;
        setTypes(
          wire.map((t) => ({
            id: t.id,
            name: t.name,
            codePrefix: t.code_prefix,
          })),
        );
      } catch {
        if (!cancelled) {
          toast.error(
            isRtl
              ? "تعذر تحميل أنواع العينات"
              : "Could not load the sample types",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isRtl]);

  /** The client name for a client id — resolved from the loaded directory. */
  const clientName = useCallback(
    (clientId: string): string => {
      const c = clients.find((x) => x.id === clientId);
      if (!c) return "";
      return isRtl ? c.nameAr : c.nameEn;
    },
    [clients, isRtl],
  );

  const typeName = useCallback(
    (typeId: string): string =>
      types.find((t) => t.id === typeId)?.name ?? "",
    [types],
  );

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ReceivingFormValues>({
    resolver: zodResolver(receivingSchema),
    defaultValues: {
      receivingDate: new Date().toISOString().slice(0, 10),
      priority: "Normal",
      mfgDate: "",
      expireDate: "",
    },
  });

  const watchedTypeId = watch("sampleTypeId");
  const watchedClientId = watch("clientId");
  const watchedMfgDate = watch("mfgDate");

  const resetForm = useCallback(() => {
    reset({
      clientId: "",
      sampleTypeId: "",
      receivingDate: new Date().toISOString().slice(0, 10),
      priority: "Normal",
      referenceNo: "",
      productName: "",
      productQty: "",
      storageCondition: "",
      batchNo: "",
      mfgDate: "",
      expireDate: "",
      description: "",
    });
  }, [reset]);

  const onSubmit = handleSubmit(async (values) => {
    const result = await container.sampleReceiving.create({
      clientId: values.clientId,
      clientName: clientName(values.clientId),
      sampleTypeId: values.sampleTypeId,
      sampleTypeName: typeName(values.sampleTypeId),
      referenceNo: values.referenceNo,
      productName: values.productName,
      productQty: values.productQty,
      storageCondition: values.storageCondition,
      batchNo: values.batchNo,
      mfgDate: values.mfgDate,
      expiryDate: values.expireDate,
      priority: values.priority,
      description: values.description,
    });

    if (!result.ok) {
      toast.error(
        result.error.message ||
          (isRtl ? "تعذر حفظ العينة" : "Could not save the sample"),
      );
      return;
    }

    setOpen(false);
    resetForm();
    await load();
    toast.success(
      isRtl
        ? `تم تسجيل العينة بنجاح — ${result.value.id}`
        : `Sample registered successfully — ${result.value.id}`,
    );
  });

  const openEdit = (sample: ReceivingSample) => {
    setSelectedSample(sample);
    reset({
      clientId: sample.clientId,
      sampleTypeId: sample.sampleTypeId,
      receivingDate: sample.receivedDate.slice(0, 10),
      priority: sample.priority,
      referenceNo: sample.referenceNo,
      productName: sample.productName,
      productQty: sample.productQty,
      storageCondition: sample.storageCondition,
      batchNo: sample.batchNo,
      mfgDate: sample.mfgDate,
      expireDate: sample.expiryDate,
      description: sample.description,
    });
    setEditOpen(true);
  };

  const onEditSubmit = handleSubmit(async (values) => {
    if (!selectedSample) return;
    const result = await container.sampleReceiving.update(selectedSample.id, {
      referenceNo: values.referenceNo,
      productName: values.productName,
      productQty: values.productQty,
      storageCondition: values.storageCondition,
      batchNo: values.batchNo,
      mfgDate: values.mfgDate,
      expiryDate: values.expireDate,
      priority: values.priority,
      description: values.description,
    });
    if (!result.ok) {
      toast.error(
        result.error.message ||
          (isRtl ? "تعذر تحديث العينة" : "Could not update the sample"),
      );
      return;
    }
    setEditOpen(false);
    await load();
    toast.success(isRtl ? "تم تحديث العينة" : "Sample updated successfully");
  });

  /** The class an input gets when its field failed validation. */
  const invalid = (field: keyof ReceivingFormValues) =>
    errors[field] ? "border-destructive focus-visible:ring-destructive/40" : "";

  const fieldError = (field: keyof ReceivingFormValues) =>
    errors[field]?.message;

  const escapeHtml = (s: string) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const handlePrint = (sample: ReceivingSample) => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error(
        isRtl
          ? "الرجاء السماح بالنوافذ المنبثقة لطباعة الملصق"
          : "Please allow pop-ups to print the label",
      );
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Label ${escapeHtml(sample.id)}</title>
          <style>
            @page { size: 2in 1.25in; margin: 0; }
            html, body { margin: 0; padding: 0; }
            body {
              font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
              width: 2in;
              height: 1.25in;
              display: flex;
              flex-direction: column;
              justify-content: space-between;
              box-sizing: border-box;
              padding: 4px 6px;
              color: #000;
              background: #fff;
            }
            .header { display: flex; justify-content: space-between; align-items: center; font-size: 7pt; font-weight: 800; border-bottom: 0.5px solid #000; padding-bottom: 2px; text-transform: uppercase; letter-spacing: 0.5px; }
            .header .brand { display: flex; align-items: center; gap: 3px; }
            .header .dot { width: 6px; height: 6px; background: #16a34a; border-radius: 50%; }
            .main { text-align: center; flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 1px; }
            .id { font-size: 11pt; font-weight: 900; letter-spacing: 0.5px; }
            .client { font-size: 6.5pt; font-weight: 700; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
            .meta { display: flex; justify-content: space-between; font-size: 5.5pt; font-weight: 600; margin-top: 1px; }
            .barcode-wrap { display: flex; justify-content: center; }
            .barcode-wrap svg { display: block; }
            .footer-row { display: flex; justify-content: space-between; font-size: 5.5pt; font-weight: 700; }
            @media print {
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <span class="brand"><span class="dot"></span>GREEN LAB</span>
            <span>${escapeHtml(sample.receivedDate.slice(0, 10))}</span>
          </div>
          <div class="main">
            <div class="id">${escapeHtml(sample.id)}</div>
            <div class="client">${escapeHtml((sample.clientName || "N/A").toUpperCase())}</div>
            <div class="meta">
              <span>PRI: ${escapeHtml(sample.priority || "Normal")}</span>
              <span>${escapeHtml(sample.storageCondition || "Ambient")}</span>
            </div>
          </div>
          <div class="barcode-wrap">${barcodeMarkup(sample.id)}</div>
          <div class="footer-row">
            <span>PN: ${escapeHtml(sample.productName || "N/A")}</span>
            <span>B: ${escapeHtml(sample.batchNo || "N/A")}</span>
          </div>
          <script>
            window.onload = function () {
              setTimeout(function () {
                window.focus();
                window.print();
                setTimeout(function () { window.close(); }, 300);
              }, 100);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card p-6 rounded-2xl border shadow-sm">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
            <Box className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {isRtl ? "استقبال العينات" : "Reception - Sample Receiving"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isRtl
                ? "تسجيل وإدارة العينات المستلمة في الاستقبال"
                : "Register and manage incoming samples at reception desk"}
            </p>
          </div>
        </div>

        <Dialog
          open={open}
          onOpenChange={(val) => {
            setOpen(val);
            if (!val) resetForm();
          }}
        >
          <DialogTrigger asChild>
            <Button size="lg" className="rounded-xl shadow-lg shadow-primary/20">
              <Plus className="mr-2 h-5 w-5" />{" "}
              {isRtl ? "إضافة عينة جديدة" : "Add New Sample"}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[800px] max-h-[90vh]">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold">
                {isRtl ? "إضافة عينة جديدة" : "Add New Sample"}
              </DialogTitle>
              <DialogDescription>
                {isRtl
                  ? "أدخل تفاصيل العينة المستلمة. رقم العينة يُسند تلقائياً عند الحفظ."
                  : "Enter the details of the received sample. The sample number is assigned automatically when you save."}
              </DialogDescription>
            </DialogHeader>

            <ScrollArea className="max-h-[60vh] pr-4">
              <form
                id="receive-form"
                onSubmit={onSubmit}
                className="grid grid-cols-2 gap-6 py-4"
                noValidate
              >
                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-client">
                    {isRtl ? "العميل" : "Customer"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={watchedClientId}
                    onValueChange={(val) => setValue("clientId", val)}
                  >
                    <SelectTrigger
                      id="receive-client"
                      className={`rounded-xl h-11 ${invalid("clientId")}`}
                    >
                      <SelectValue
                        placeholder={isRtl ? "اختر العميل" : "Select Customer"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {clients.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {isRtl ? c.nameAr : c.nameEn}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldError("clientId") && (
                    <p className="text-xs text-destructive">
                      {fieldError("clientId")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-type">
                    {isRtl ? "نوع العينة" : "Sample Type"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={watchedTypeId}
                    onValueChange={(val) => setValue("sampleTypeId", val)}
                  >
                    <SelectTrigger
                      id="receive-type"
                      className={`rounded-xl h-11 ${invalid("sampleTypeId")}`}
                    >
                      <SelectValue
                        placeholder={
                          isRtl ? "اختر نوع العينة" : "Select Sample Type"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {types.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldError("sampleTypeId") && (
                    <p className="text-xs text-destructive">
                      {fieldError("sampleTypeId")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-date">
                    {isRtl ? "تاريخ الاستلام" : "Receiving Date"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-date"
                    type="date"
                    className={`rounded-xl h-11 ${invalid("receivingDate")}`}
                    {...register("receivingDate")}
                  />
                  {fieldError("receivingDate") && (
                    <p className="text-xs text-destructive">
                      {fieldError("receivingDate")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-priority">
                    {isRtl ? "الأولوية" : "Priority"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={watch("priority")}
                    onValueChange={(val) =>
                      setValue("priority", val as ReceivingFormValues["priority"])
                    }
                  >
                    <SelectTrigger id="receive-priority" className="rounded-xl h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Normal">Normal</SelectItem>
                      <SelectItem value="High">High</SelectItem>
                      <SelectItem value="Urgent">Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                  {fieldError("priority") && (
                    <p className="text-xs text-destructive">
                      {fieldError("priority")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-reference">
                    {isRtl ? "الرقم المرجعي" : "Reference No"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-reference"
                    required
                    placeholder={isRtl ? "الرقم المرجعي" : "Reference No"}
                    className={`rounded-xl h-11 ${invalid("referenceNo")}`}
                    {...register("referenceNo")}
                  />
                  {fieldError("referenceNo") && (
                    <p className="text-xs text-destructive">
                      {fieldError("referenceNo")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-product">
                    {isRtl ? "اسم المنتج" : "Product Name"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-product"
                    required
                    placeholder={isRtl ? "اسم المنتج" : "Product Name"}
                    className={`rounded-xl h-11 ${invalid("productName")}`}
                    {...register("productName")}
                  />
                  {fieldError("productName") && (
                    <p className="text-xs text-destructive">
                      {fieldError("productName")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-qty">
                    {isRtl ? "كمية المنتج" : "Product Qty"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-qty"
                    required
                    placeholder={isRtl ? "كمية المنتج" : "Product Qty"}
                    className={`rounded-xl h-11 ${invalid("productQty")}`}
                    {...register("productQty")}
                  />
                  {fieldError("productQty") && (
                    <p className="text-xs text-destructive">
                      {fieldError("productQty")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-storage">
                    {isRtl ? "حالة التخزين" : "Storage Condition"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-storage"
                    required
                    placeholder={
                      isRtl ? "حالة التخزين" : "Storage Condition"
                    }
                    className={`rounded-xl h-11 ${invalid("storageCondition")}`}
                    {...register("storageCondition")}
                  />
                  {fieldError("storageCondition") && (
                    <p className="text-xs text-destructive">
                      {fieldError("storageCondition")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-batch">
                    {isRtl ? "رقم الدفعة" : "Batch No"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-batch"
                    required
                    placeholder={isRtl ? "رقم الدفعة" : "Batch No"}
                    className={`rounded-xl h-11 ${invalid("batchNo")}`}
                    {...register("batchNo")}
                  />
                  {fieldError("batchNo") && (
                    <p className="text-xs text-destructive">
                      {fieldError("batchNo")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-mfg">
                    {isRtl ? "تاريخ التصنيع" : "Mfg Date"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-mfg"
                    type="date"
                    required
                    className={`rounded-xl h-11 ${invalid("mfgDate")}`}
                    {...register("mfgDate")}
                  />
                  {fieldError("mfgDate") && (
                    <p className="text-xs text-destructive">
                      {fieldError("mfgDate")}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="font-bold" htmlFor="receive-expire">
                    {isRtl ? "تاريخ الانتهاء" : "Expire Date"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="receive-expire"
                    type="date"
                    required
                    // The browser refuses an expiry date before the mfg date.
                    // The zod `superRefine` and the server both enforce it too
                    // — this is just the first line of defence.
                    min={watchedMfgDate || undefined}
                    className={`rounded-xl h-11 ${invalid("expireDate")}`}
                    {...register("expireDate")}
                  />
                  {fieldError("expireDate") && (
                    <p className="text-xs text-destructive">
                      {fieldError("expireDate")}
                    </p>
                  )}
                </div>

                <div className="col-span-2 space-y-2">
                  <Label className="font-bold" htmlFor="receive-description">
                    {isRtl ? "الوصف" : "Description"}{" "}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Textarea
                    id="receive-description"
                    required
                    rows={3}
                    placeholder={isRtl ? "وصف العينة" : "Sample description"}
                    className={`rounded-xl ${invalid("description")}`}
                    {...register("description")}
                  />
                  {fieldError("description") && (
                    <p className="text-xs text-destructive">
                      {fieldError("description")}
                    </p>
                  )}
                </div>

                <div className="col-span-2 rounded-xl bg-muted/50 border p-3 text-sm text-muted-foreground">
                  {isRtl
                    ? "رقم العينة يُسند تلقائياً من نوع العينة عند الحفظ."
                    : "The sample number is assigned automatically from the sample type when you save."}
                </div>
              </form>
            </ScrollArea>

            <DialogFooter className="pt-4 border-t">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                {isRtl ? "إلغاء" : "Cancel"}
              </Button>
              <Button type="submit" form="receive-form" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isRtl ? "حفظ العينة" : "Save Sample"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Samples Table */}
      <Card className="rounded-2xl border-none shadow-sm overflow-hidden">
        <CardContent className="p-0">
          <div className="flex items-center gap-3 p-4 border-b">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setOffset(0);
                  setSearch(e.target.value);
                }}
                placeholder={
                  isRtl
                    ? "ابحث برقم العينة أو المنتج..."
                    : "Search by sample number or product..."
                }
                className="ps-9 rounded-xl"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-muted/50 border-b">
                <tr>
                  <th className="p-4 text-xs font-bold uppercase text-muted-foreground">
                    {isRtl ? "رقم العينة" : "Sample No"}
                  </th>
                  <th className="p-4 text-xs font-bold uppercase text-muted-foreground">
                    {isRtl ? "العميل" : "Customer"}
                  </th>
                  <th className="p-4 text-xs font-bold uppercase text-muted-foreground">
                    {isRtl ? "نوع العينة" : "Sample Type"}
                  </th>
                  <th className="p-4 text-xs font-bold uppercase text-muted-foreground">
                    {isRtl ? "اسم المنتج" : "Product Name"}
                  </th>
                  <th className="p-4 text-xs font-bold uppercase text-muted-foreground">
                    {isRtl ? "تاريخ الاستلام" : "Date"}
                  </th>
                  <th className="p-4 text-xs font-bold uppercase text-muted-foreground">
                    {isRtl ? "الحالة" : "Status"}
                  </th>
                  <th className="p-4 text-xs font-bold uppercase text-muted-foreground text-right">
                    {isRtl ? "الإجراءات" : "Actions"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {isLoading && (
                  <tr>
                    <td colSpan={7} className="p-10 text-center">
                      <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
                    </td>
                  </tr>
                )}
                {!isLoading && samples.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="p-10 text-center text-muted-foreground"
                    >
                      {isRtl
                        ? "لا توجد عينات مسجلة بعد"
                        : "No samples registered yet"}
                    </td>
                  </tr>
                )}
                {samples.map((sample) => (
                  <tr
                    key={sample.id}
                    className="hover:bg-muted/30 transition-colors group"
                  >
                    <td className="p-4 font-mono font-bold text-primary">
                      {sample.id}
                    </td>
                    <td className="p-4 font-medium">
                      {sample.clientName || clientName(sample.clientId)}
                    </td>
                    <td className="p-4">
                      {sample.sampleTypeName || typeName(sample.sampleTypeId)}
                    </td>
                    <td className="p-4">{sample.productName}</td>
                    <td className="p-4 text-sm text-muted-foreground">
                      {sample.receivedDate.slice(0, 10)}
                    </td>
                    <td className="p-4">
                      <StatusBadge status={sample.status} />
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg"
                          onClick={() => {
                            setSelectedSample(sample);
                            setViewOpen(true);
                          }}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg"
                          onClick={() => openEdit(sample)}
                        >
                          <Edit2 className="h-4 w-4 text-amber-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg"
                          onClick={() => {
                            setSelectedSample(sample);
                            setPrintPreviewOpen(true);
                          }}
                        >
                          <Printer className="h-4 w-4 text-primary" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between p-4 border-t text-sm">
            <p className="text-muted-foreground">
              {isRtl
                ? `${total} عينة`
                : `${total} sample${total === 1 ? "" : "s"}`}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                {isRtl ? "السابق" : "Previous"}
              </Button>
              <span className="text-muted-foreground">
                {Math.floor(offset / PAGE_SIZE) + 1} / {pageCount}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                {isRtl ? "التالي" : "Next"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-[800px] max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>
              {isRtl ? "تعديل بيانات العينة" : "Edit Sample Data"}
            </DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[60vh] pr-4">
            <form
              id="edit-form"
              onSubmit={onEditSubmit}
              className="grid grid-cols-2 gap-6 py-4"
              noValidate
            >
              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-client">
                  {isRtl ? "العميل" : "Customer"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={watchedClientId}
                  onValueChange={(val) => setValue("clientId", val)}
                >
                  <SelectTrigger id="edit-client" className="rounded-xl h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {isRtl ? c.nameAr : c.nameEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-type">
                  {isRtl ? "نوع العينة" : "Sample Type"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={watchedTypeId}
                  onValueChange={(val) => setValue("sampleTypeId", val)}
                >
                  <SelectTrigger id="edit-type" className="rounded-xl h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {types.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-priority">
                  {isRtl ? "الأولوية" : "Priority"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={watch("priority")}
                  onValueChange={(val) =>
                    setValue("priority", val as ReceivingFormValues["priority"])
                  }
                >
                  <SelectTrigger id="edit-priority" className="rounded-xl h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Normal">Normal</SelectItem>
                    <SelectItem value="High">High</SelectItem>
                    <SelectItem value="Urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-reference">
                  {isRtl ? "الرقم المرجعي" : "Reference No"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-reference"
                  required
                  className={`rounded-xl h-11 ${invalid("referenceNo")}`}
                  {...register("referenceNo")}
                />
                {fieldError("referenceNo") && (
                  <p className="text-xs text-destructive">
                    {fieldError("referenceNo")}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-product">
                  {isRtl ? "اسم المنتج" : "Product Name"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-product"
                  required
                  className={`rounded-xl h-11 ${invalid("productName")}`}
                  {...register("productName")}
                />
                {fieldError("productName") && (
                  <p className="text-xs text-destructive">
                    {fieldError("productName")}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-qty">
                  {isRtl ? "كمية المنتج" : "Product Qty"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-qty"
                  required
                  className={`rounded-xl h-11 ${invalid("productQty")}`}
                  {...register("productQty")}
                />
                {fieldError("productQty") && (
                  <p className="text-xs text-destructive">
                    {fieldError("productQty")}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-storage">
                  {isRtl ? "حالة التخزين" : "Storage Condition"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-storage"
                  required
                  className={`rounded-xl h-11 ${invalid("storageCondition")}`}
                  {...register("storageCondition")}
                />
                {fieldError("storageCondition") && (
                  <p className="text-xs text-destructive">
                    {fieldError("storageCondition")}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-batch">
                  {isRtl ? "رقم الدفعة" : "Batch No"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-batch"
                  required
                  className={`rounded-xl h-11 ${invalid("batchNo")}`}
                  {...register("batchNo")}
                />
                {fieldError("batchNo") && (
                  <p className="text-xs text-destructive">
                    {fieldError("batchNo")}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-mfg">
                  {isRtl ? "تاريخ التصنيع" : "Mfg Date"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-mfg"
                  type="date"
                  required
                  className={`rounded-xl h-11 ${invalid("mfgDate")}`}
                  {...register("mfgDate")}
                />
                {fieldError("mfgDate") && (
                  <p className="text-xs text-destructive">
                    {fieldError("mfgDate")}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="font-bold" htmlFor="edit-expire">
                  {isRtl ? "تاريخ الانتهاء" : "Expire Date"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-expire"
                  type="date"
                  required
                  min={watchedMfgDate || undefined}
                  className={`rounded-xl h-11 ${invalid("expireDate")}`}
                  {...register("expireDate")}
                />
                {fieldError("expireDate") && (
                  <p className="text-xs text-destructive">
                    {fieldError("expireDate")}
                  </p>
                )}
              </div>

              <div className="col-span-2 space-y-2">
                <Label className="font-bold" htmlFor="edit-description">
                  {isRtl ? "الوصف" : "Description"}{" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="edit-description"
                  required
                  rows={3}
                  className={`rounded-xl ${invalid("description")}`}
                  {...register("description")}
                />
                {fieldError("description") && (
                  <p className="text-xs text-destructive">
                    {fieldError("description")}
                  </p>
                )}
              </div>
            </form>
          </ScrollArea>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditOpen(false)}>
              {isRtl ? "إلغاء" : "Cancel"}
            </Button>
            <Button type="submit" form="edit-form" disabled={isSubmitting}>
              {isRtl ? "تحديث" : "Update"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Dialog */}
      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="h-5 w-5 text-primary" />
              {isRtl ? "تفاصيل العينة" : "Sample Detail"}
            </DialogTitle>
          </DialogHeader>
          {selectedSample && (
            <div className="space-y-4 py-4">
              <div className="bg-primary/5 p-4 rounded-2xl flex items-center justify-between border border-primary/10">
                <div>
                  <p className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                    {isRtl ? "رقم العينة" : "Sample ID"}
                  </p>
                  <p className="text-xl font-mono font-black text-primary">
                    {selectedSample.id}
                  </p>
                </div>
                <Badge variant="outline" className="bg-white">
                  {selectedSample.priority}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-y-4 text-sm px-2">
                <div className="space-y-1">
                  <p className="text-muted-foreground font-medium flex items-center gap-1">
                    <User className="h-3 w-3" /> {isRtl ? "العميل" : "Customer"}
                  </p>
                  <p className="font-bold">
                    {selectedSample.clientName ||
                      clientName(selectedSample.clientId)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground font-medium flex items-center gap-1">
                    <Calendar className="h-3 w-3" /> {isRtl ? "تاريخ الاستلام" : "Date"}
                  </p>
                  <p className="font-bold">
                    {selectedSample.receivedDate.slice(0, 10)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground font-medium flex items-center gap-1">
                    <Package className="h-3 w-3" /> {isRtl ? "اسم المنتج" : "Product"}
                  </p>
                  <p className="font-bold">{selectedSample.productName}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground font-medium flex items-center gap-1">
                    <Hash className="h-3 w-3" /> {isRtl ? "رقم الدفعة" : "Batch No"}
                  </p>
                  <p className="font-bold">{selectedSample.batchNo || "N/A"}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground font-medium flex items-center gap-1">
                    <Thermometer className="h-3 w-3" />{" "}
                    {isRtl ? "حالة التخزين" : "Condition"}
                  </p>
                  <p className="font-bold">
                    {selectedSample.storageCondition || "Ambient"}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground font-medium flex items-center gap-1">
                    <Hash className="h-3 w-3" /> {isRtl ? "الكمية" : "Qty"}
                  </p>
                  <p className="font-bold">{selectedSample.productQty || "N/A"}</p>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              className="w-full rounded-xl"
              onClick={() => {
                if (selectedSample) setPrintPreviewOpen(true);
              }}
            >
              <Printer className="mr-2 h-4 w-4" />{" "}
              {isRtl ? "طباعة الملصق" : "Print Label"}
            </Button>
            <Button
              className="w-full rounded-xl"
              onClick={() => setViewOpen(false)}
            >
              {isRtl ? "إغلاق" : "Close"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Print Label Preview Dialog */}
      <Dialog open={printPreviewOpen} onOpenChange={setPrintPreviewOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Printer className="h-5 w-5 text-primary" />
              {isRtl ? "معاينة ملصق العينة" : "Sample Reception Label"}
            </DialogTitle>
            <DialogDescription>
              {isRtl
                ? "معاينة الملصق قبل الطباعة. الملصق بحجم 2 × 1.25 بوصة."
                : "Preview the label before printing. Label size is 2 × 1.25 in."}
            </DialogDescription>
          </DialogHeader>

          {selectedSample && (
            <div className="space-y-4 py-2">
              <div className="flex justify-center">
                <div
                  className="bg-white border-2 border-dashed border-muted-foreground/30 rounded-lg p-3 shadow-inner"
                  style={{ width: "fit-content" }}
                >
                  <div
                    className="bg-white text-black flex flex-col justify-between box-border"
                    style={{
                      width: "320px",
                      height: "200px",
                      padding: "8px 10px",
                      fontFamily:
                        'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
                    }}
                  >
                    <div className="flex justify-between items-center text-[10px] font-extrabold border-b border-black/70 pb-1 uppercase tracking-wider">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-green-600 inline-block" />
                        GREEN LAB
                      </span>
                      <span>{selectedSample.receivedDate.slice(0, 10)}</span>
                    </div>
                    <div className="flex-1 flex flex-col items-center justify-center text-center gap-0.5">
                      <div className="text-[16px] font-black tracking-wide">
                        {selectedSample.id}
                      </div>
                      <div className="text-[10px] font-bold truncate max-w-full">
                        {(selectedSample.clientName || "N/A").toUpperCase()}
                      </div>
                      <div className="flex justify-between w-full text-[8.5px] font-semibold mt-0.5">
                        <span>PRI: {selectedSample.priority || "Normal"}</span>
                        <span>
                          {selectedSample.storageCondition || "Ambient"}
                        </span>
                      </div>
                    </div>
                    <div className="flex justify-center">
                      <BarcodeMock value={selectedSample.id} width={260} height={70} />
                    </div>
                    <div className="flex justify-between text-[8.5px] font-bold">
                      <span>PN: {selectedSample.productName || "N/A"}</span>
                      <span>B: {selectedSample.batchNo || "N/A"}</span>
                    </div>
                  </div>
                </div>
              </div>

              <Separator />

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-muted-foreground">
                    {isRtl ? "رقم العينة" : "Sample No"}
                  </p>
                  <p className="font-mono font-bold">{selectedSample.id}</p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-muted-foreground">
                    {isRtl ? "العميل" : "Customer"}
                  </p>
                  <p className="font-bold truncate">
                    {selectedSample.clientName ||
                      clientName(selectedSample.clientId)}
                  </p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-muted-foreground">
                    {isRtl ? "المنتج" : "Product"}
                  </p>
                  <p className="font-bold truncate">
                    {selectedSample.productName || "N/A"}
                  </p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-muted-foreground">
                    {isRtl ? "رقم الدفعة" : "Batch No"}
                  </p>
                  <p className="font-bold">{selectedSample.batchNo || "N/A"}</p>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setPrintPreviewOpen(false)}>
              {isRtl ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              className="rounded-xl"
              onClick={() => {
                if (!selectedSample) return;
                handlePrint(selectedSample);
                toast.success(
                  isRtl
                    ? "جاري إرسال الملصق للطباعة..."
                    : "Sending label to printer...",
                );
              }}
            >
              <Printer className="mr-2 h-4 w-4" />
              {isRtl ? "طباعة" : "Print"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * The barcode markup for the print window.
 *
 * The on-screen preview uses the shared `<BarcodeMock />` component; the
 * printed label is a standalone HTML document, so it needs the markup
 * inlined. The two must agree — hence the shared width/height.
 */
function barcodeMarkup(value: string, width = 260, height = 70): string {
  const valueStr = value || "SAMPLE";
  const segments: { bar: boolean; width: number }[] = [];
  segments.push({ bar: false, width: 8 });
  segments.push(
    { bar: true, width: 2 },
    { bar: false, width: 1 },
    { bar: true, width: 1 },
    { bar: false, width: 2 },
    { bar: true, width: 2 },
    { bar: false, width: 1 },
  );
  for (const char of valueStr) {
    const code = char.charCodeAt(0);
    const w1 = ((code * 7) % 3) + 1;
    const w2 = ((code * 13) % 3) + 1;
    const w3 = ((code * 19) % 3) + 1;
    segments.push({ bar: true, width: w1 });
    segments.push({ bar: false, width: 1 });
    segments.push({ bar: true, width: w2 });
    segments.push({ bar: false, width: 1 });
    segments.push({ bar: true, width: w3 });
    segments.push({ bar: false, width: 1 });
  }
  segments.push(
    { bar: true, width: 2 },
    { bar: false, width: 1 },
    { bar: true, width: 3 },
    { bar: false, width: 1 },
    { bar: true, width: 2 },
  );
  segments.push({ bar: false, width: 8 });

  const totalUnits = segments.reduce((sum, s) => sum + s.width, 0);
  const unitWidth = width / totalUnits;
  const barHeight = height - 18;

  let cursor = 0;
  const bars = segments
    .map((seg) => {
      const x = cursor;
      cursor += seg.width * unitWidth;
      if (!seg.bar) return "";
      return `<rect x="${x.toFixed(2)}" y="0" width="${(seg.width * unitWidth).toFixed(2)}" height="${barHeight}" fill="black"/>`;
    })
    .join("");

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <rect x="0" y="0" width="${width}" height="${barHeight}" fill="white"/>
      ${bars}
      <text x="${width / 2}" y="${height - 4}" text-anchor="middle" font-size="10" font-family="ui-monospace, Menlo, monospace" font-weight="600" fill="black" letter-spacing="0.5">${escapeHtmlStatic(valueStr)}</text>
    </svg>
  `;
}

/** Escape a string for inclusion in the print window's HTML. */
function escapeHtmlStatic(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
