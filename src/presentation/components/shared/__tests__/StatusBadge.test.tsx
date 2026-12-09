/**
 * @vitest-environment jsdom
 *
 * The status badge — the backend's `SampleStatus` vocabulary.
 *
 * The badge is shared by every page that shows a status, and it renders an
 * unrecognised status as a neutral `outline` badge. So a missing entry is
 * not a cosmetic gap: a sample in `awaiting_review`, `reported` or
 * `cancelled` would read as "no status at all".
 *
 * The six backend statuses are the ones `GET /samples` accepts in its
 * `status` filter, so they are the ones the samples list puts on screen.
 */

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { StatusBadge } from "@/presentation/components/shared/StatusBadge";

describe("the status badge", () => {
  it("labels each of the backend's six statuses", () => {
    const cases: [string, string][] = [
      ["received", "Received"],
      ["in_progress", "In Progress"],
      ["awaiting_review", "Awaiting Review"],
      ["approved", "Approved"],
      ["reported", "Reported"],
      ["cancelled", "Cancelled"],
    ];

    for (const [status, label] of cases) {
      const { unmount } = render(<StatusBadge status={status} />);
      expect(screen.getByText(label)).toBeTruthy();
      unmount();
    }
  });

  it("renders an unrecognised status as its own text, not a blank", () => {
    render(<StatusBadge status="something_new" />);
    expect(screen.getByText("something_new")).toBeTruthy();
  });

  it("gives awaiting_review its own label, distinct from In Review", () => {
    // `awaiting_review` (the backend's workflow status) and `in_review` (the
    // lab-workflow status) are DIFFERENT values. Folding them together
    // would tell a user a sample is in a stage it is not in.
    const { unmount } = render(<StatusBadge status="awaiting_review" />);
    expect(screen.getByText("Awaiting Review")).toBeTruthy();
    expect(screen.queryByText("In Review")).toBeNull();
    unmount();

    render(<StatusBadge status="in_review" />);
    expect(screen.getByText("In Review")).toBeTruthy();
  });

  it("renders a cancelled sample in the destructive red tone", () => {
    // `cancelled` is in `DESTRUCTIVE_STATUSES`, so it must not read as an
    // ordinary in-flight status. The badge paints the red tone (the tone
    // class wins over the variant's background via tailwind-merge), so
    // assert on the tone the user actually sees.
    const { container } = render(<StatusBadge status="cancelled" />);
    const className = container.querySelector("div")?.className ?? "";
    expect(className).toContain("text-red-700");
  });

  it("matches the status case-insensitively", () => {
    // The lab-workflow store capitalises ("Approved"); the wire lowercases
    // ("approved"). Both must land on the same green badge, or the same
    // sample reads differently on two pages.
    const lower = render(<StatusBadge status="approved" />);
    const lowerClass = lower.container.querySelector("div")?.className ?? "";
    lower.unmount();

    const upper = render(<StatusBadge status="Approved" />);
    const upperClass = upper.container.querySelector("div")?.className ?? "";

    expect(upperClass).toBe(lowerClass);
    expect(upperClass).toContain("text-green-700");
  });
});
