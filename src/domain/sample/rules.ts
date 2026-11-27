/**
 * Sample domain rules — pure functions, no React, no I/O.
 *
 * These are EXTRACTED, not invented. `currentStage` and `roleForStage`
 * currently live in `infrastructure/mock/data/samples.ts`; they are domain
 * logic sitting in an infrastructure file, which is precisely the layering
 * mistake this refactor exists to remove. Behaviour is unchanged.
 */
import type { ApprovalStage, Test } from "./model";
import type { Role } from "@/shared/lib/types";

/** The stage that must approve this test right now, or null if none pending. */
export function currentStage(
  test: Pick<Test, "reviewStatus" | "approvals">,
): ApprovalStage | null {
  if (test.reviewStatus === "qa_approved") return null;
  if (test.reviewStatus === "awaiting_lab_supervisor") return "lab_supervisor";
  if (test.reviewStatus === "awaiting_tech_manager") return "tech_manager";
  if (test.reviewStatus === "awaiting_qa") return "qa";
  return null;
}

/** Role that owns a stage — single source of truth for UI gating. */
export function roleForStage(stage: ApprovalStage): Role {
  switch (stage) {
    case "lab_supervisor":
      return "lab_manager";
    case "tech_manager":
      return "admin";
    case "qa":
      return "admin";
  }
}