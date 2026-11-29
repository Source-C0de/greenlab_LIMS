import { useAppContext } from "@/presentation/providers/AppContext";
import { cn } from "@/shared/lib/utils";
import type { AuthUser } from "@/domain/identity/model";
import { useRoleLabelRecord } from "@/presentation/hooks/useRoleLabels";

interface RoleAvatarProps {
  user: Pick<AuthUser, "fullName" | "username" | "role" | "fullNameAr">;
  size?: "sm" | "md";
  showRole?: boolean;
  className?: string;
}

function initialsOf(name: string | undefined | null, fallback: string | undefined | null): string {
  const trimmed = (name ?? "").trim();
  if (trimmed) {
    // Use the first letter of the first whitespace-separated word.
    return trimmed.split(/\s+/)[0].slice(0, 1).toUpperCase();
  }
  // Both inputs may be missing on a partial user object — fall back to "?".
  const fb = (fallback ?? "").trim();
  return (fb.slice(0, 1) || "?").toUpperCase();
}

/**
 * Compact avatar + name + role display. Used in Header and Sidebar.
 * Bilingual: shows the language-appropriate name; falls back to username.
 */
export function RoleAvatar({ user, size = "md", showRole = true, className }: RoleAvatarProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const t = (en: string, ar: string) => (isRtl ? ar : en);

  const displayName = isRtl && user.fullNameAr ? user.fullNameAr : user.fullName || user.username;
  // The role label comes from the role registry — the same source the Users
  // pages read — so a role reads identically everywhere it is shown, and a
  // CUSTOM role (created through the Roles admin page) gets its own name
  // instead of a hard-coded guess. An unknown slug degrades to the raw
  // slug, never to a blank.
  const roleLabel = useRoleLabelRecord(user.role ?? "");
  const initial = initialsOf(displayName, user.username);

  const circle =
    size === "sm"
      ? "h-8 w-8 text-sm"
      : "h-10 w-10 text-base";

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div
        className={cn(
          circle,
          "rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold shrink-0",
        )}
        aria-hidden="true"
      >
        {initial}
      </div>
      {(showRole || displayName) && (
        <div className="flex flex-col min-w-0">
          {displayName && (
            <span className="text-sm font-medium truncate">{displayName}</span>
          )}
          {showRole && (
            <span className="text-xs text-muted-foreground truncate">
              {t(roleLabel.labelEn, roleLabel.labelAr)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}