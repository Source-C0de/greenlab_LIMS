import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * The styling for a table's "no rows" cell.
 *
 * Every empty table states the same thing the same way — a tall, centred,
 * muted cell. It was six copies of the same four classes; one constant keeps
 * them from drifting apart.
 */
export const EMPTY_CELL_CLASS = "h-24 text-center text-muted-foreground"

