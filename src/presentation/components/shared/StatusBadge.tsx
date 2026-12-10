import { Badge } from "@/shared/ui/badge";

interface StatusBadgeProps {
  status?: string;
  className?: string;
}

const STATUS_LABELS: Record<string, string> = {
  submitted_for_review: "In Review",
  in_review: "In Review",
  changes_requested: "Changes Requested",
  in_progress: "In Progress",
  awaiting_lab_supervisor: "Pending Lab Supervisor",
  awaiting_tech_manager: "Pending Technical Manager",
  awaiting_qa: "Pending QA",
  qa_approved: "QA Approved",
  // The backend's `SampleStatus` vocabulary. `awaiting_review` is a
  // DISTINCT value from the `in_review` / `submitted_for_review` pair above,
  // so it gets its own label rather than being folded into "In Review".
  received: "Received",
  awaiting_review: "Awaiting Review",
  approved: "Approved",
  reported: "Reported",
  cancelled: "Cancelled",
  // The quotation vocabulary. `issued` and `reissued` are the two states a
  // quotation can be COPIED FROM — the sample detail page's "Add from
  // Quotation" dialog offers exactly those.
  issued: "Issued",
  reissued: "Reissued",
  superseded: "Superseded",
};

const FALLBACK_STATUS = "pending";

/**
 * The colour each tone paints the badge with.
 *
 * The classes are built from the tone name so the six palettes cannot drift
 * apart — the green, amber, purple, indigo, cyan, blue, violet, sky and red
 * variants were six copies of the same four-class recipe.
 */
const TONE_CLASSES = {
  green:
    "bg-green-500/15 text-green-700 dark:text-green-400 border-green-500/30 hover:bg-green-500/25",
  amber:
    "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/25",
  purple:
    "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30 hover:bg-purple-500/25",
  indigo:
    "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/25",
  cyan:
    "bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/30 hover:bg-cyan-500/25",
  blue:
    "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30 hover:bg-blue-500/25",
  violet:
    "bg-violet-500/15 text-violet-700 dark:text-violet-400 border-violet-500/30 hover:bg-violet-500/25",
  sky: "bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30 hover:bg-sky-500/25",
  red: "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30 hover:bg-red-500/25",
} as const;

type Tone = keyof typeof TONE_CLASSES;

/**
 * The tone each status paints.
 *
 * A status with no entry falls back to the neutral `outline` badge, which is
 * what an unrecognised status should look like — not a colour that implies
 * a meaning the status does not have.
 */
const STATUS_TONES: Record<string, Tone> = {
  approved: "green",
  paid: "green",
  ok: "green",
  active: "green",
  final: "green",
  qa_approved: "green",
  te_approved: "green",
  sales_order_confirmed: "green",
  ready_for_receiving: "green",
  issued: "green",
  reissued: "violet",

  testing: "amber",
  pending: "amber",
  submitted: "amber",
  "low stock": "amber",
  trial: "amber",
  csr_drafting: "amber",
  quotation_drafting: "amber",

  review: "purple",
  submitted_for_review: "purple",
  in_review: "purple",
  awaiting_lab_supervisor: "purple",

  awaiting_tech_manager: "indigo",
  awaiting_qa: "cyan",
  awaiting_review: "indigo",

  received: "blue",
  draft: "blue",
  in_progress: "blue",
  client_requested: "blue",

  reissue: "violet",
  te_pending: "violet",
  sales_order_pending: "violet",

  supplementary: "sky",

  te_rejected: "red",
  rejected: "red",
  overdue: "red",
  expired: "red",
  changes_requested: "red",
  cancelled: "red",

  reported: "cyan",
};

/** The statuses that also read as a destructive badge, not just a red one. */
const DESTRUCTIVE_STATUSES = new Set([
  "te_rejected",
  "rejected",
  "overdue",
  "expired",
  "changes_requested",
  "cancelled",
]);

export function StatusBadge({ status, className = "" }: StatusBadgeProps) {
  const safeStatus = status ?? FALLBACK_STATUS;
  const lower = safeStatus.toLowerCase();

  const tone = STATUS_TONES[lower];
  const variant = DESTRUCTIVE_STATUSES.has(lower)
    ? "destructive"
    : tone
      ? "default"
      : "outline";
  const colorClass = tone ? TONE_CLASSES[tone] : "";

  const label = STATUS_LABELS[lower] ?? safeStatus;

  return (
    <Badge variant={variant} className={`${colorClass} ${className}`}>
      {label}
    </Badge>
  );
}
