import { useTheme } from "next-themes";
import {
  Moon,
  Sun,
  Bell,
  Search,
  Globe,
  Menu,
  Loader2,
  CheckCircle2,
  XCircle,
  LogOut,
} from "lucide-react";
import { useLocation } from "wouter";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useAuth } from "@/presentation/providers/AuthContext";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { Input } from "@/shared/ui/input";
import { Badge } from "@/shared/ui/badge";
import { RoleAvatar } from "@/presentation/components/auth/RoleAvatar";
import { NotificationBell } from "./NotificationBell";
import { isApiEnabled, ApiError } from "@/infrastructure/api/api";
import { ALL_MENU_STORAGE_KEYS } from "@/shared/lib/menuStorageKeys";
import { useHealth } from "@/infrastructure/api/tanstack-queries";

interface HeaderProps {
  toggleSidebar: () => void;
}

/**
 * Tiny status pill that surfaces the dev/backend API connection.
 * Renders nothing when VITE_USE_API is unset — zero visual impact by default.
 */
function ApiStatusBadge() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const t = (en: string, ar: string) => (isRtl ? ar : en);

  // `useHealth` must be called unconditionally — a hook after an early
  // return changes the hook count between renders and React unmounts the
  // whole tree ("Rendered more hooks than during the previous render").
  // `useHealth` is itself a no-op when the API is disabled.
  const { isLoading, isError, error, data } = useHealth();

  if (!isApiEnabled()) return null;

  // ── Developer diagnostics ──────────────────────────────────────────────
  // The API status badge is a DEV-ONLY affordance: it is a connectivity
  // probe for someone wiring the frontend to a backend, not a piece of
  // application UI. On a deployed server a badge reading "API: 422" in the
  // top nav looks like a broken system to an operator, and "API: ok" adds
  // nothing they cannot learn from the page itself.
  //
  // `import.meta.env.DEV` is true ONLY under `npm run dev` (Vite's dev
  // server) and false for ANY build output — `vite build` and
  // `vite preview` both set it false. It is keyed to the COMMAND, not to an
  // env file, so no deployment can accidentally switch it back on.
  //
  // NOTE: `useHealth()` above MUST stay unconditional — a hook after an
  // early return changes the hook count between renders, and React unmounts
  // the whole tree when that happens.
  if (!import.meta.env.DEV) return null;

  const labelEn = "API";
  const labelAr = "API";

  let content: JSX.Element;
  if (isLoading) {
    content = (
      <>
        <Loader2 className="h-3 w-3 me-1 animate-spin" />
        <span>{t(`${labelEn}: …`, `${labelAr}: …`)}</span>
      </>
    );
  } else if (isError) {
    const status = error instanceof ApiError ? error.status : "?";
    content = (
      <>
        <XCircle className="h-3 w-3 me-1" />
        <span>{t(`${labelEn}: ${status}`, `${labelAr}: ${status}`)}</span>
      </>
    );
  } else {
    const status = data?.status ?? "ok";
    content = (
      <>
        <CheckCircle2 className="h-3 w-3 me-1" />
        <span>{t(`${labelEn}: ${status}`, `${labelAr}: ${status}`)}</span>
      </>
    );
  }

  const variant = isError ? "destructive" : isLoading ? "secondary" : "default";

  return (
    <Badge
      variant={variant}
      className="font-mono text-[10px] uppercase tracking-wide"
      title={isRtl ? "حالة الاتصال بالخادم" : "Backend connection status"}
    >
      {content}
    </Badge>
  );
}

export function Header({ toggleSidebar }: HeaderProps) {
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, currentRole } = useAppContext();
  const { user, logout, superadminUser, superadminLogout } = useAuth();
  // The header only needs to *navigate*, never to read the current path.
  const [, setLocation] = useLocation();

  const isRtl = language === "ar";

  // The account menu describes whichever identity is signed in. The TENANT
  // identity is primary when both exist — it is the laboratory identity the
  // account menu has always described.
  const accountUser = user ?? superadminUser;

  /**
   * Clear the sandbox permission mirrors.
   *
   * Deliberately NOT dropped: it stops the next user from inheriting the
   * previous user's permission toggles. The keys come from
   * `ALL_MENU_STORAGE_KEYS` so the cleanup cannot drift from the writers. It
   * used to remove `glims_role_menu_matrix_v1` while the live key is
   * `glims_role_menu_matrix_v2`, so the mirror survived logout and the next
   * user on the same browser inherited it.
   */
  const clearSandboxPermissions = () => {
    try {
      window.localStorage.removeItem("glims_role_permissions_v1");
      for (const key of ALL_MENU_STORAGE_KEYS) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // ignore — localStorage may be unavailable
    }
  };

  /**
   * Sign out of the **tenant** session and return to the tenant login.
   *
   * The sandbox-key cleanup lives here (and only here) so the platform
   * sign-out does not wipe a lab user's permission mirrors — the two
   * identities are independent.
   */
  const handleTenantLogout = async () => {
    clearSandboxPermissions();
    await logout();
    setLocation("/login");
  };

  /**
   * Sign out of the **PLATFORM** session and return to the platform login.
   *
   * NOT `/login`: the superadmin authenticated at `/superadmin` and has no
   * tenant credentials, so the tenant login screen is a dead end for them.
   * The platform logout must land back on `/superadmin`.
   *
   * It calls `superadminLogout()`, NOT `logout()` — the two token families
   * are separate, and signing out of the tenant session would leave the
   * platform session intact (and vice versa).
   */
  const handlePlatformLogout = async () => {
    await superadminLogout();
    setLocation("/superadmin");
  };

  return (
    <header className="no-print h-16 border-b bg-card flex items-center justify-between px-4 sticky top-0 z-30">
      <div className="flex items-center gap-4 flex-1">
        <Button variant="ghost" size="icon" onClick={toggleSidebar} className="md:hidden">
          <Menu className="h-5 w-5" />
        </Button>
        <div className="relative w-full max-w-md hidden md:flex items-center">
          <Search className={`absolute h-4 w-4 text-muted-foreground ${isRtl ? 'right-3' : 'left-3'}`} />
          <Input 
            placeholder={isRtl ? "البحث في المختبر..." : "Search laboratory..."} 
            className={`bg-muted/50 ${isRtl ? 'pr-9' : 'pl-9'}`}
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <ApiStatusBadge />

        <Button
          variant="ghost"
          size="icon"
          onClick={() => setLanguage(language === "en" ? "ar" : "en")}
          title={isRtl ? "Switch to English" : "التبديل للعربية"}
        >
          <Globe className="h-5 w-5" />
          <span className="sr-only">Toggle language</span>
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
        >
          <Sun className="h-5 w-5 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
          <Moon className="absolute h-5 w-5 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
          <span className="sr-only">Toggle theme</span>
        </Button>

        <NotificationBell />

        {/*
          The account dropdown renders for EITHER identity.

          A superadmin has `user === null` and `superadminUser !== null` — the
          previous `user ? … : static circle` branch therefore gave them a dead
          circle with no menu and, crucially, NO LOGOUT BUTTON.
        */}
        {accountUser ? (
          <DropdownMenu>
            {/* `asChild` so the avatar itself becomes the button — Radix
                merges its trigger props onto it instead of nesting a
                <button> inside a <button>, which is invalid HTML and
                breaks keyboard activation. */}
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ms-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={isRtl ? "قائمة الحساب" : "Account menu"}
              >
                <RoleAvatar user={accountUser} size="sm" showRole={false} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {/* Profile header. Reuses `RoleAvatar` so the bilingual
                  name + role logic stays in exactly one place rather than
                  being duplicated here. */}
              <DropdownMenuLabel className="font-normal">
                <RoleAvatar user={accountUser} showRole />
              </DropdownMenuLabel>

              {/* A dual-session visitor also sees the platform identity. */}
              {user && superadminUser && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="font-normal">
                    <RoleAvatar user={superadminUser} showRole />
                  </DropdownMenuLabel>
                </>
              )}

              <DropdownMenuSeparator />

              {/* The platform sign-out. Offered whenever a platform session
                  exists — for a platform-only session it is the ONLY item,
                  and for a dual session its label says which session it
                  ends. */}
              {superadminUser && (
                <DropdownMenuItem
                  onSelect={(e) => {
                    // Radix closes the menu on select; prevent that so the
                    // menu doesn't snap shut mid-redirect. The sign-out and
                    // navigation unmount this header anyway.
                    e.preventDefault();
                    void handlePlatformLogout();
                  }}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                  {user
                    ? isRtl
                      ? "تسجيل الخروج من المنصة"
                      : "Sign out of platform"
                    : isRtl
                      ? "تسجيل الخروج"
                      : "Logout"}
                </DropdownMenuItem>
              )}

              {/* The tenant sign-out. */}
              {user && (
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.preventDefault();
                    void handleTenantLogout();
                  }}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                  {isRtl ? "تسجيل الخروج" : "Logout"}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          // No session at all → no logout to offer. A plain role-initial
          // circle, not a menu trigger.
          <div className="h-8 w-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-medium text-sm ms-2">
            {currentRole.charAt(0).toUpperCase()}
          </div>
        )}
      </div>
    </header>
  );
}
