import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/shared/ui/card";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Switch } from "@/shared/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { Badge } from "@/shared/ui/badge";
import { isApiEnabled } from "@/infrastructure/api/api";
import { describeApiError } from "@/infrastructure/api/errors";
import {
  useProfile,
  useUpdateProfile,
} from "@/infrastructure/api/tanstack-queries";
import { useAuth } from "@/presentation/providers/AuthContext";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { useRoleLabelRecord } from "@/presentation/hooks/useRoleLabels";
import { SignatureUploader } from "@/presentation/components/features/profile/SignatureUploader";
import { formatDateTime } from "@/shared/lib/date-format";
import { profileLabelsByLanguage } from "@/shared/i18n/domains/profile";
import { container } from "@/infrastructure/di/container";
import type { AuthUser } from "@/domain/identity/model";

export default function Settings() {
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage your account and laboratory preferences</p>
      </div>

      <Tabs defaultValue="profile" className="space-y-4">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="laboratory">Laboratory Details</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <PersonalInformation />
        </TabsContent>

        <TabsContent value="laboratory">
          <Card>
            <CardHeader>
              <CardTitle>Laboratory Configuration</CardTitle>
              <CardDescription>Manage your tenant's official details used in reports and invoices.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="labName">Laboratory Name (English)</Label>
                <Input id="labName" defaultValue="GreenLabLIMS Central Facility" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="labNameAr">Laboratory Name (Arabic)</Label>
                <Input id="labNameAr" defaultValue="جرين لاب ليمز - المرفق المركزي" dir="rtl" />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="cr">CR Number</Label>
                  <Input id="cr" defaultValue="1010123456" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vat">VAT Registration Number</Label>
                  <Input id="vat" defaultValue="300000000000003" />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="iso">ISO/IEC 17025 Accreditation No.</Label>
                <Input id="iso" defaultValue="TEST-1234-SA" />
              </div>
              <Button>Update Details</Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications">
          <Card>
            <CardHeader>
              <CardTitle>Alert Preferences</CardTitle>
              <CardDescription>Choose what events trigger email or in-app notifications.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between border-b pb-4">
                <div className="space-y-0.5">
                  <Label className="text-base">Sample Received</Label>
                  <p className="text-sm text-muted-foreground">Notify when a new sample is logged in the system.</p>
                </div>
                <Switch defaultChecked />
              </div>
              <div className="flex items-center justify-between border-b pb-4">
                <div className="space-y-0.5">
                  <Label className="text-base">Critical/Urgent Priority</Label>
                  <p className="text-sm text-muted-foreground">Immediate alert for high priority tests.</p>
                </div>
                <Switch defaultChecked />
              </div>
              <div className="flex items-center justify-between pb-4">
                <div className="space-y-0.5">
                  <Label className="text-base">Low Inventory Alert</Label>
                  <p className="text-sm text-muted-foreground">Weekly digest of items falling below minimum stock.</p>
                </div>
                <Switch defaultChecked />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Personal Information
// ---------------------------------------------------------------------------

/**
 * The editable fields of the signed-in user's own record.
 *
 * ONLY the self-service fields are here. `email` is the login identity and
 * `users.username` carries a unique index, so both belong to an
 * administrator (`PATCH /admin/users/:id`) — they are rendered read-only
 * below, never submitted.
 */
interface ProfileForm {
  fullNameEn: string;
  fullNameAr: string;
  positionTitle: string;
}

const EMPTY_FORM: ProfileForm = {
  fullNameEn: "",
  fullNameAr: "",
  positionTitle: "",
};

/** The human-readable labels for the user lifecycle statuses. */
const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  trial: "Trial",
  suspended: "Suspended",
  disabled: "Disabled",
};

/**
 * The signed-in user's own record, read from the server and editable.
 *
 * ── Where the data comes from ────────────────────────────────────────────
 *
 * API mode: `GET /api/v1/auth/me` (`useProfile`). That endpoint returns the
 * SELF-SERVICE view of the user — `ProfileOut` on the backend — carrying the
 * username, the Arabic name, the position title, the status and the
 * last-login time.
 *
 * Mock mode: the session's user (`useAuth`). The mock adapter already
 * produces one from the seeded directory (`mock/repositories/authSession.ts`),
 * so the page shows a real record in both modes.
 *
 * ── The platform route ────────────────────────────────────────────────────
 * This page is rendered by BOTH `/settings` (tenant) and `/admin/settings`
 * (platform, `platformOnly`). `GET /api/v1/auth/me` is guarded by
 * `get_current_user`, which accepts the TENANT token only
 * (`backend/app/core/deps.py:64`) — so a platform session would get a 401
 * ("Wrong token type", or "Not authenticated" with no tenant token).
 *
 * So the tenant query is turned OFF when there is no tenant session, and the
 * card falls back to the PLATFORM identity (`superadminUser`, which carries
 * `fullName` / `fullNameAr`). The platform record has no `username` /
 * `position_title`, so those fields render empty — the same as anywhere else
 * the platform identity is shown.
 *
 * The card is READ-ONLY on the platform route. `PATCH /api/v1/auth/me` and
 * the `/api/v1/auth/me/signature` endpoints are tenant-only too, and the
 * platform API exposes NO equivalent — the superadmin can change its own
 * PASSWORD (`PATCH /api/superadmin/auth/me/password`) but not its display
 * name. So the editable fields, the signature uploader and the Save button
 * are hidden on a platform session rather than left to fire a request that
 * can only 401.
 */
function PersonalInformation() {
  const api = isApiEnabled();
  const { user: sessionUser, superadminUser } = useAuth();
  // The tenant profile query only makes sense for a TENANT session.
  const profileQuery = useProfile({ enabled: sessionUser !== null });
  const updateProfile = useUpdateProfile();

  // A platform session has no tenant counterpart for the self-service
  // profile endpoints, so the whole editable half of the card is off.
  const isPlatformSession = sessionUser === null && superadminUser !== null;

  const serverUser: AuthUser | null = api
    ? (profileQuery.data ?? superadminUser ?? null)
    : sessionUser;

  // ── Form state ──────────────────────────────────────────────────────────
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof ProfileForm, string>>>({});

  // Seed the form from the loaded record.
  //
  // The effect is keyed on the SERVER values, not on the form state, so it
  // only re-seeds when the record itself changes — a re-render (a keystroke,
  // a re-render of a parent) never wipes what the user is typing.
  const fullNameEn = serverUser?.fullName ?? "";
  const fullNameAr = serverUser?.fullNameAr ?? "";
  const positionTitle = serverUser?.positionTitle ?? "";

  useEffect(() => {
    setForm({
      fullNameEn,
      fullNameAr,
      positionTitle,
    });
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullNameEn, fullNameAr, positionTitle]);

  const roleRecord = useRoleLabelRecord(serverUser?.role ?? "");

  // The server-resolved permission set. Read UNCONDITIONALLY — hooks cannot
  // be conditional, and the early returns below (`!serverUser`) would
  // otherwise leave the hook order dependent on the render path.
  const permissions = usePermissions();

  const { language } = useAppContext();
  const isRtl = language === "ar";
  const labels = profileLabelsByLanguage[isRtl ? "ar" : "en"];

  // The signature block is gated on the `signature.hold` PERMISSION, not on
  // a role slug.
  //
  // The old gate read the RAW role slug and compared it to the literal
  // `"admin"` — because the backend's rule was a DENY-list ("every role
  // EXCEPT `admin` may hold a signature"). ADR 0011 transposed that
  // deny-list into a grant: `signature.hold` is a permission every role
  // holds EXCEPT `admin`, and the backend's `_assert_may_have_signature`
  // now checks that permission.
  //
  // Reading the permission set instead of the slug also fixes the old
  // custom-role bug: `normaliseRole` used to map an UNKNOWN slug to
  // `admin`, which would have hidden the block from a user the backend
  // allows. (The normaliser no longer does that — it passes unknown slugs
  // through verbatim — but the permission check is the right gate anyway.)
  const canUseSignature = permissions.has("signature.hold");

  // `useMemo` would buy nothing here — three string comparisons are cheaper
  // than the hook's own dependency bookkeeping.
  const dirty =
    form.fullNameEn !== fullNameEn ||
    form.fullNameAr !== fullNameAr ||
    form.positionTitle !== positionTitle;

  function validate(values: ProfileForm): Partial<Record<keyof ProfileForm, string>> {
    const found: Partial<Record<keyof ProfileForm, string>> = {};
    // The backend's `UserUpdate.full_name` has `min_length=1`.
    if (values.fullNameEn.trim().length < 1) found.fullNameEn = "Full name is required";
    if (values.fullNameEn.length > 255) found.fullNameEn = "Must be 255 characters or fewer";
    if (values.fullNameAr.length > 255) found.fullNameAr = "Must be 255 characters or fewer";
    if (values.positionTitle.length > 255)
      found.positionTitle = "Must be 255 characters or fewer";
    return found;
  }

  function handleSubmit() {
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    // The payload carries ONLY the self-service fields, in the backend's
    // snake_case wire format (`app/domains/auth/schemas.py::UserUpdate`).
    const body = {
      full_name: form.fullNameEn.trim(),
      full_name_ar: form.fullNameAr.trim() || null,
      position_title: form.positionTitle.trim() || null,
    };

    updateProfile.mutate(body, {
      onSuccess: async () => {
        toast.success("Profile updated");

        // The header renders the user's name from the SESSION, not from a
        // query (`RoleAvatar` reads `AuthContext.user`). Publishing the
        // updated user through the session port is what makes the avatar
        // follow a name change without a page reload.
        const updateCurrentUser = container.auth.updateCurrentUser;
        if (updateCurrentUser) {
          try {
            await updateCurrentUser({
              fullName: body.full_name,
              fullNameAr: body.full_name_ar,
              positionTitle: body.position_title,
            });
          } catch {
            // The profile WAS saved — only the session publish failed. The
            // header catches up on the next session refresh, so this is not
            // worth failing the whole action over.
          }
        }
      },
      onError: (err) => {
        const message = describeApiError(err, "en");
        toast.error(message.en);
      },
    });
  }

  // ── Loading / error states ──────────────────────────────────────────────
  if (api && profileQuery.isLoading) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Loading your profile…
        </CardContent>
      </Card>
    );
  }

  if (api && profileQuery.isError) {
    const message = describeApiError(profileQuery.error, "en");
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-destructive">
          {message.en}
        </CardContent>
      </Card>
    );
  }

  if (!serverUser) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          No profile is loaded for the signed-in user.
        </CardContent>
      </Card>
    );
  }

  const status = serverUser.status ?? (serverUser.isActive ? "active" : "disabled");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Personal Information</CardTitle>
        <CardDescription>
          Your account details. Some fields are managed by your laboratory administrator.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* ── Editable ───────────────────────────────────────────────── */}
        {/* On a platform session these are read-only: the self-service
            write endpoints are tenant-only and the platform API has no
            equivalent (see the note above). */}
        <div className="grid gap-4 md:grid-cols-2">
          <ProfileField
            id="profileFullNameEn"
            label="Full Name (English)"
            error={errors.fullNameEn}
          >
            <Input
              id="profileFullNameEn"
              value={form.fullNameEn}
              onChange={(e) =>
                setForm((f) => ({ ...f, fullNameEn: e.target.value }))
              }
              readOnly={isPlatformSession}
              disabled={isPlatformSession}
            />
          </ProfileField>
          <ProfileField
            id="profileFullNameAr"
            label="Full Name (Arabic)"
            error={errors.fullNameAr}
          >
            <Input
              id="profileFullNameAr"
              value={form.fullNameAr}
              onChange={(e) =>
                setForm((f) => ({ ...f, fullNameAr: e.target.value }))
              }
              readOnly={isPlatformSession}
              disabled={isPlatformSession}
              dir="rtl"
            />
          </ProfileField>
        </div>

        <ProfileField
          id="profilePositionTitle"
          label="Position Title"
          error={errors.positionTitle}
        >
          <Input
            id="profilePositionTitle"
            value={form.positionTitle}
            onChange={(e) =>
              setForm((f) => ({ ...f, positionTitle: e.target.value }))
            }
            readOnly={isPlatformSession}
            disabled={isPlatformSession}
          />
        </ProfileField>

        {/* ── Read-only ──────────────────────────────────────────────── */}
        <div className="grid gap-4 md:grid-cols-2">
          <ProfileField
            id="profileEmail"
            label="Email"
            hint="Your login identifier — managed by your administrator."
          >
            <Input id="profileEmail" value={serverUser.email ?? ""} readOnly disabled />
          </ProfileField>
          <ProfileField
            id="profileUsername"
            label="Username"
            hint="Managed by your administrator."
          >
            <Input id="profileUsername" value={serverUser.username ?? ""} readOnly disabled />
          </ProfileField>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <ProfileField id="profileRole" label="Role">
            <Input id="profileRole" value={roleRecord.labelEn} readOnly disabled />
          </ProfileField>
          <ProfileField id="profileStatus" label="Status">
            <div className="flex h-9 items-center">
              {/* A badge is not a form control, so it cannot be associated
                  with the label by `htmlFor`. The `aria-label` carries the
                  field name instead. */}
              <Badge variant="outline" aria-label="Status">
                {STATUS_LABELS[status] ?? status}
              </Badge>
            </div>
          </ProfileField>
        </div>

        <ProfileField id="profileLastLogin" label="Last Login">
          <Input
            id="profileLastLogin"
            value={formatDateTime(serverUser.lastLoginAt, "en")}
            readOnly
            disabled
          />
        </ProfileField>

        {/* ── Signature ───────────────────────────────────────────── */}
        {/* Self-service signature image. Hidden for tenant admins — the
            backend refuses the same role with 403 (see
            `backend/app/domains/auth/router_signature.py`).
            The gate reads the RAW role slug, not the normalised one:
            `normaliseRole` maps an unknown slug to `admin`, which would
            hide the block from a tenant-defined custom role.

            Also hidden on a platform session — the signature endpoints are
            tenant-only and the platform API has no equivalent.

            The signature has its own upload, so it sits OUTSIDE the
            `handleSubmit` flow and is never part of the PATCH body. */}
        {api && canUseSignature && !isPlatformSession && (
          <SignatureUploader
            hasSignature={!!serverUser.signature}
            labels={labels}
          />
        )}

        {/* The Save button writes to `PATCH /api/v1/auth/me` — tenant-only.
            On a platform session there is nothing to save, so it is hidden
            rather than left to fire a request that can only 401. */}
        {!isPlatformSession && (
          <div className="flex items-center gap-3">
            <Button
              onClick={handleSubmit}
              disabled={updateProfile.isPending || !dirty}
            >
              {updateProfile.isPending ? "Saving…" : "Save Changes"}
            </Button>
            {dirty && !updateProfile.isPending && (
              <span className="text-sm text-muted-foreground">
                You have unsaved changes.
              </span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * A labelled field with an optional error message and an optional hint.
 *
 * The label is associated with the control by `htmlFor`. Read-only fields
 * that are NOT form controls (the status badge) carry their own
 * `aria-label` instead, so the label text still reaches the user.
 */
function ProfileField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
