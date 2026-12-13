import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/shared/ui/dialog";
import { Button } from "@/shared/ui/button";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useAnalysts, type Analyst } from "@/presentation/hooks/useAnalysts";
import { Search, UserCircle, Check } from "lucide-react";
import { Input } from "@/shared/ui/input";
import { useMemo, useState } from "react";

interface AssignAnalystDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onAssign: (analyst: Analyst) => void;
  currentAnalyst?: string | null;
}

/**
 * Assign a single technician to a SAMPLE.
 *
 * This is the sample-level action, and `Sample.assignedAnalyst` holds a
 * single DISPLAY NAME — so this dialog stays single-select even though the
 * test-level picker supports several. It reads the same real staff
 * directory (`useAnalysts`) instead of the hardcoded `mockAnalysts`
 * fixture, so the people listed are the ones this tenant actually has.
 */
export function AssignAnalystDialog({
  isOpen,
  onClose,
  onAssign,
  currentAnalyst,
}: AssignAnalystDialogProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const [search, setSearch] = useState("");
  const { analysts } = useAnalysts();

  // Filtered CLIENT-SIDE: the backend's `q` does not match `full_name_ar`,
  // so an Arabic search sent to the server would match nothing.
  const filteredAnalysts = useMemo(() => {
    const q = search.trim();
    if (!q) return analysts;
    const lower = q.toLowerCase();
    return analysts.filter(
      (a) =>
        a.name.toLowerCase().includes(lower) ||
        a.nameAr.includes(q) ||
        a.email.toLowerCase().includes(lower)
    );
  }, [analysts, search]);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{isRtl ? "تعيين محلل" : "Assign Analyst"}</DialogTitle>
        </DialogHeader>

        <div className="py-4 space-y-4">
          <div className="relative">
            <Search className={`absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground ${isRtl ? 'right-3 left-auto' : ''}`} />
            <Input
              placeholder={isRtl ? "البحث عن محلل..." : "Search analysts..."}
              className={isRtl ? "pr-9" : "pl-9"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <ScrollArea className="h-[300px] border rounded-md p-2">
            <div className="space-y-1">
              {filteredAnalysts.map((analyst) => (
                <div
                  key={analyst.id}
                  className={`flex items-center justify-between p-3 rounded-md cursor-pointer hover:bg-muted transition-colors ${currentAnalyst === analyst.name ? 'bg-primary/5 border border-primary/20' : ''}`}
                  onClick={() => onAssign(analyst)}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary shrink-0">
                      <UserCircle className="h-6 w-6" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">
                        {isRtl ? analyst.nameAr || analyst.name : analyst.name}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {analyst.positionTitle ?? analyst.role}
                      </p>
                      {/* Two people can share a name. The position title and
                          the role above tell them apart — the email is NOT
                          shown, because `/lab-staff` deliberately omits it
                          (it is personal data, and the directory route that
                          exposes it is admin-only). */}
                    </div>
                  </div>
                  {currentAnalyst === analyst.name && <Check className="h-4 w-4 text-primary shrink-0" />}
                </div>
              ))}
              {filteredAnalysts.length === 0 && (
                <div className="py-8 text-center text-muted-foreground text-sm">
                  {isRtl ? "لا يوجد نتائج" : "No results found"}
                </div>
              )}
            </div>
          </ScrollArea>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {isRtl ? "إلغاء" : "Cancel"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
