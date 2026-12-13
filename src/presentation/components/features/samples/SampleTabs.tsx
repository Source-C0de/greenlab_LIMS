import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import {
  Beaker,
  Info,
  Paperclip,
  History,
  Activity,
  Plus,
  Copy,
  ClipboardList,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { TestTable, type TestTableTest } from "@/presentation/components/features/tests/TestTable";
import { AddTestToSampleDialog, type NewSampleTest } from "@/presentation/components/features/samples/AddTestToSampleDialog";
import { AddTestFromQuotationDialog } from "@/presentation/components/features/samples/AddTestFromQuotationDialog";
import { ReplicateTestsDialog } from "@/presentation/components/features/samples/ReplicateTestsDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { SampleTimeline } from "@/presentation/components/shared/SampleTimeline";
import type { MockSample } from "@/infrastructure/mock/data/samples";

interface SampleTabsProps {
  sample: MockSample;
  onViewTest: (id: string) => void;
  /**
   * Receives the new tests to add.
   *
   * It may be ASYNCHRONOUS: the write goes to the server, so the caller has
   * to be able to await it — the dialog keeps its "Confirm Add" button
   * disabled until the write settles, and the page owns the success or
   * failure message.
   *
   * The second argument is the SOURCE QUOTATION'S NUMBER, when the rows
   * came from a quotation.
   */
  onAddTest: (
    tests: NewSampleTest[],
    sourceQuotationNumber?: string,
  ) => void | Promise<void>;
  onUpdateTest: (testId: string, patch: Partial<TestTableTest>) => void;
  /** Edit ONE PARAMETER ROW — the test's id and the parameter's id. */
  onEditTest?: (testId: string, parameterId: string) => void;
  onDeleteTest?: (testId: string) => void;
}

export function SampleTabs({
  sample,
  onViewTest,
  onAddTest,
  onUpdateTest,
  onEditTest,
  onDeleteTest,
}: SampleTabsProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";

  // Server-resolved permission set (ADR 0011). `scope.own_client` marks a
  // portal-scoped user who may only see their own client's records, so the
  // lab-side test actions stay hidden for them.
  const permissions = usePermissions();
  const isOwnClientScope = permissions.has("scope.own_client");
  const [isAddTestOpen, setIsAddTestOpen] = useState(false);
  const [isAddFromQuotationOpen, setIsAddFromQuotationOpen] = useState(false);
  const [isReplicateOpen, setIsReplicateOpen] = useState(false);

  // The workflow stage the sample has reached.
  //
  // The status vocabulary differs by source: the mock lab-workflow store
  // capitalises ("Testing", "Review", "Approved") while the backend's
  // `SampleStatus` enum is lowercase ("in_progress", "awaiting_review",
  // "approved"). Both must land on the same timeline, so compare
  // case-insensitively and accept either spelling of each stage.
  const status = (sample.status ?? "").toLowerCase();
  const isTesting = status === "testing" || status === "in_progress";
  const isReview = status === "review" || status === "awaiting_review";
  // "reported" is the backend's terminal state after approval.
  const isApproved = status === "approved" || status === "reported";

  const timelineSteps = [
    { label: "Sample Received", status: "completed" as const, date: sample.receivedDate, actor: "Reception" },
    { label: "Logged in LIMS", status: "completed" as const, date: sample.receivedDate, actor: "System" },
    { label: "Assigned to Analyst", status: sample.assignedAnalyst ? "completed" as const : "pending" as const, date: sample.assignedAnalyst ? sample.receivedDate : undefined, actor: sample.assignedAnalyst || undefined },
    { label: "Testing in Progress", status: isTesting ? "current" as const : (isReview || isApproved ? "completed" as const : "pending" as const) },
    { label: "Results Review", status: isReview ? "current" as const : (isApproved ? "completed" as const : "pending" as const) },
    { label: "Final Approval", status: isApproved ? "completed" as const : "pending" as const, date: sample.completedDate || undefined },
  ];

  /** A missing value renders as an em dash, never as an empty gap. */
  const orDash = (value?: string) => (value && value.trim() ? value : "—");

  return (
    <Tabs defaultValue="tests" className="w-full" dir={isRtl ? "rtl" : "ltr"}>
      <TabsList className="mb-6 h-12 p-1 bg-muted/50 w-full justify-start gap-2 border">
        <TabsTrigger value="tests" className="gap-2 px-6 data-[state=active]:bg-background data-[state=active]:shadow-sm">
          <Beaker className="w-4 h-4" />
          {isRtl ? "الاختبارات" : "Tests"}
        </TabsTrigger>
        <TabsTrigger value="info" className="gap-2 px-6 data-[state=active]:bg-background data-[state=active]:shadow-sm">
          <Info className="w-4 h-4" />
          {isRtl ? "معلومات العينة" : "Sample Information"}
        </TabsTrigger>
        <TabsTrigger value="attachments" className="gap-2 px-6 data-[state=active]:bg-background data-[state=active]:shadow-sm">
          <Paperclip className="w-4 h-4" />
          {isRtl ? "المرفقات" : "Attachments"}
        </TabsTrigger>
        <TabsTrigger value="audit" className="gap-2 px-6 data-[state=active]:bg-background data-[state=active]:shadow-sm">
          <History className="w-4 h-4" />
          {isRtl ? "سجل المراجعة" : "Audit Trail"}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="tests" className="space-y-6 animate-in fade-in-50 duration-300">
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2">
              <Beaker className="w-4 h-4" />
              {isRtl ? "قائمة الاختبارات" : "Test List"}
              <span className="text-[10px] font-mono text-muted-foreground/70">
                ({sample.tests?.length ?? 0})
              </span>
            </h3>
            {!isOwnClientScope && (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsReplicateOpen(true)}
                  disabled={(sample.tests?.length ?? 0) === 0}
                  title={
                    (sample.tests?.length ?? 0) === 0
                      ? isRtl
                        ? "لا توجد اختبارات لتكرارها"
                        : "No tests to replicate"
                      : isRtl
                        ? "تكرار هذه الاختبارات إلى عينات أخرى"
                        : "Replicate these tests to other samples"
                  }
                >
                  <Copy className="mr-2 h-4 w-4" />
                  {isRtl ? "تكرار إلى عينات أخرى" : "Replicate to Samples"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsAddFromQuotationOpen(true)}
                  title={
                    isRtl
                      ? "إضافة اختبار من عرض السعر"
                      : "Add test from Quotation"
                  }
                >
                  <ClipboardList className="mr-2 h-4 w-4" />
                  {isRtl ? "إضافة من عرض سعر" : "Add from Quotation"}
                </Button>
                <Button size="sm" onClick={() => setIsAddTestOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  {isRtl ? "إضافة اختبار" : "Add Test"}
                </Button>
              </div>
            )}
          </div>
          <TestTable
            tests={sample.tests || []}
            onViewTest={onViewTest}
            onUpdateTest={onUpdateTest}
            onEditTest={onEditTest}
            onDeleteTest={onDeleteTest}
          />
        </div>
      </TabsContent>

      <TabsContent value="info" className="space-y-6 animate-in fade-in-50 duration-300">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Info className="w-4 h-4 text-primary" />
                {isRtl ? "التعريف" : "Identification"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
               <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "رقم الدفعة" : "BATCH / LOT NUMBER"}</p>
                <p className="text-sm font-medium">{orDash(sample.batchNumber)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "المنتج" : "PRODUCT"}</p>
                <p className="text-sm font-medium">{orDash(sample.sampleName)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "رقم المرجع" : "REFERENCE NO."}</p>
                <p className="text-sm font-medium">{orDash(sample.referenceNo)}</p>
              </div>
               <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "ظروف التخزين" : "STORAGE CONDITIONS"}</p>
                <p className="text-sm font-medium">{orDash(sample.storageCondition)}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" />
                {isRtl ? "تفاصيل الاستلام" : "Reception Details"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "تاريخ الاستلام" : "RECEIVED DATE"}</p>
                <p className="text-sm font-medium">{orDash(sample.receivedDate)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "الكمية" : "QUANTITY"}</p>
                <p className="text-sm font-medium">{orDash(sample.productQty)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "تاريخ التصنيع" : "MFG DATE"}</p>
                <p className="text-sm font-medium">{orDash(sample.mfgDate)}</p>
              </div>
               <div>
                <p className="text-xs text-muted-foreground font-semibold">{isRtl ? "تاريخ انتهاء الصلاحية" : "EXPIRY DATE"}</p>
                <p className="text-sm font-medium">{orDash(sample.expiryDate)}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      <TabsContent value="attachments" className="animate-in fade-in-50 duration-300">
        <Card className="border-dashed border-2 bg-muted/20">
          <CardContent className="h-64 flex flex-col items-center justify-center text-center p-6">
            <Paperclip className="h-10 w-10 text-muted-foreground mb-4 opacity-20" />
            <p className="text-sm text-muted-foreground mb-4">
              {isRtl ? "اسحب وأسقط الملفات هنا للتحميل" : "Drag & drop files here to upload documentation"}
            </p>
            <Button variant="outline">{isRtl ? "إضافة مرفق" : "Select Files"}</Button>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="audit" className="animate-in fade-in-50 duration-300">
        <Card>
          <CardContent className="pt-6">
            <SampleTimeline steps={timelineSteps} />
          </CardContent>
        </Card>
      </TabsContent>

      <AddTestToSampleDialog
        isOpen={isAddTestOpen}
        onClose={() => setIsAddTestOpen(false)}
        onAdd={(newTests) => {
          onAddTest(newTests);
          setIsAddTestOpen(false);
        }}
        sampleId={sample.id}
      />

      <AddTestFromQuotationDialog
        isOpen={isAddFromQuotationOpen}
        onClose={() => setIsAddFromQuotationOpen(false)}
        onAdd={async (newTests, sourceQuotationNumber) => {
          await onAddTest(newTests, sourceQuotationNumber);
          setIsAddFromQuotationOpen(false);
        }}
        sampleId={sample.id}
        clientId={sample.clientId}
      />

      <ReplicateTestsDialog
        sourceSample={sample}
        isOpen={isReplicateOpen}
        onClose={() => setIsReplicateOpen(false)}
      />
    </Tabs>
  );
}
