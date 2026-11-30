/**
 * Mock `AuthSession` adapter — the demo/sandbox login.
 *
 * Reproduces the pre-port mock behaviour exactly, so switching AuthContext
 * onto this adapter is behaviour-preserving:
 *
 *   - Login always succeeds. There is no credential check in mock mode — the
 *     login screen has always been a role picker, not a real authenticator
 *     (see `PUKU.md`: "Login is a demo role picker").
 *   - The active role comes from the `glims_role_override` localStorage key
 *     that `AppContext` reads and writes, so a role chosen in the sandbox
 *     permissions panel survives a refresh. Reading and writing the SAME key
 *     is what keeps the two in sync — introducing a second key here would
 *     silently fork the two systems.
 *   - The token is a synthetic string. Nothing validates it, because nothing
 *     talks to a server in this mode.
 *
 * WHY THE ROLE OVERRIDE IS READ HERE AND NOT PASSED IN: the login form has no
 * role field. The role is ambient, persisted state that both the login screen
 * and `AppContext.setCurrentRole` need to agree on. Duplicating that key in the
 * adapter and the provider would let them drift, so the key lives in exactly
 * one place — this module — and `AppContext` is repointed at it in the
 * AuthContext refactor.
 */

import type {
  AuthSession,
  Credentials,
  ProfilePatch,
  Session,
} from "@/domain/identity/ports";
import { applyProfilePatch } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { mockUsers, type SaaSUser } from "@/infrastructure/mock/data/users";
import { PLATFORM_ROLES, TENANT_ROLES, type Role } from "@/shared/lib/types";

const ROLE_OVERRIDE_KEY = "glims_role_override";

/** Every role the mock role-picker may select. */
const ROLES: readonly Role[] = [...PLATFORM_ROLES, ...TENANT_ROLES];

function readRoleOverride(): Role | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ROLE_OVERRIDE_KEY);
    if (!raw) return null;
    return (ROLES as readonly string[]).includes(raw) ? (raw as Role) : null;
  } catch {
    return null;
  }
}

function writeRoleOverride(role: Role | null): void {
  if (typeof window === "undefined") return;
  try {
    if (role === null) window.localStorage.removeItem(ROLE_OVERRIDE_KEY);
    else window.localStorage.setItem(ROLE_OVERRIDE_KEY, role);
  } catch {
    // localStorage unavailable (private mode / quota) — the override simply
    // does not survive a refresh.
  }
}

/** Read the ambient role without touching the network. Exported for AppContext. */
export function currentMockRole(): Role {
  return readRoleOverride() ?? "admin";
}

/**
 * Seeded directory records that may sign in.
 *
 * A `trial` account is a real business state (a client on a free trial), so it
 * is allowed to sign in. A `suspended` account is NOT — it is locked out.
 */
const SIGNIN_ALLOWED_STATUSES = new Set(["active", "trial"]);

/**
 * The seeded directory record for a role, or `undefined` when there is none.
 *
 * Where several records share a role the ACTIVE one wins, so the mapping is
 * deterministic — `admin` has two (U002 active, U008 suspended).
 */
function seededUserFor(role: Role): SaaSUser | undefined {
  const candidates = mockUsers.filter((u) => u.role === role);
  return (
    candidates.find((u) => u.status === "active") ??
    candidates.find((u) => SIGNIN_ALLOWED_STATUSES.has(u.status)) ??
    undefined
  );
}

/**
 * The identity the mock session presents for a role.
 *
 * WHY A SEEDED DIRECTORY RECORD AND NOT A SYNTHETIC ONE: the "Prepared by"
 * fields on a client request are stamped from the signed-in user and are
 * meant to name a REAL person in the user directory. A synthetic
 * `Mock receptionist` / `MOCK-receptionist` has no directory row, so it can
 * never be matched against a real user — the stamp would name nobody.
 *
 * EXPORTED so a mock repository that must STAMP AN ACTOR — the quotation
 * approve/reject actions record who signed off — can name the same user
 * the session presents, instead of inventing a second identity mapping.
 */
export function mockUserFor(role: Role): AuthUser {
  const now = new Date().toISOString();
  const seeded = seededUserFor(role);

  if (seeded) {
    return {
      id: seeded.id,
      username: seeded.username,
      email: seeded.email,
      fullName: seeded.fullNameEn,
      fullNameAr: seeded.fullNameAr || null,
      positionTitle: seeded.positionTitle ?? null,
      role: seeded.role,
      isActive: seeded.status !== "suspended" && seeded.status !== "disabled",
      status: seeded.status,
      // `SaaSUser` carries no `clientId`, so the client role keeps the seeded
      // `C001` linkage the mock has always used.
      clientId: role === "client" ? "C001" : null,
      lastLoginAt: seeded.lastLoginAt ?? now,
      createdAt: seeded.createdAt,
      updatedAt: now,
    };
  }

  // No seeded record for this role (the `platform_*` slugs). Fall back to a
  // synthetic identity so the sandbox role picker still works. The id lives
  // in its own namespace so it can never collide with a directory row.
  return {
    id: `PLATFORM-${role}`,
    username: role,
    email: `${role}@greenlablims.sa`,
    fullName: role
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" "),
    fullNameAr: null,
    positionTitle: null,
    role,
    isActive: true,
    status: "active",
    clientId: null,
    lastLoginAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

/** Stable token per session; not validated anywhere in mock mode. */
let mockToken = 0;
function nextToken(): string {
  mockToken += 1;
  return `mock-token-${mockToken}`;
}

/**
 * Monotonic generation, mirroring the HTTP adapter. The mock adapter resolves
 * synchronously so it cannot actually lose a race, but keeping the counter
 * means the two adapters have the same shape and a future async mock (delayed
 * responses, simulated latency) inherits the guard for free.
 */
function createMockAuthSession(): AuthSession & { setRole(role: Role): void } {
  let authGeneration = 0;
  function nextGeneration(): number {
    authGeneration += 1;
    return authGeneration;
  }

  let currentSession: Session | null = null;
  const listeners = new Set<(session: Session | null) => void>();

  function publish(): void {
    for (const fn of listeners) fn(currentSession);
  }

  function sessionFor(role: Role): Session {
    return {
      user: mockUserFor(role),
      token: nextToken(),
      // No real expiry in mock mode; the far-future date simply stops any
      // caller that reads it from treating the session as already-expired.
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };
  }

  return {
    async restore(): Promise<Session | null> {
      // Mock mode has no persisted session across reloads by design — the app
      // boots anonymous and the user picks a role. Returning null (rather than
      // inventing a session) keeps `AuthContext`'s loading → anonymous
      // transition identical to what it does today when the API is off.
      currentSession = null;
      publish();
      return null;
    },

    async signIn(_credentials: Credentials): Promise<Session> {
      // Credentials are ignored on purpose — see the file header.
      currentSession = sessionFor(currentMockRole());
      publish();
      return currentSession;
    },

    adoptSession(session: Session): void {
      // Mock mode has no OTP flow, so nothing produces a session to adopt. If
      // one arrives anyway (e.g. a caller reusing an HTTP-shaped response), take
      // it at face value rather than dropping the user on the floor.
      nextGeneration();
      currentSession = session;
      publish();
    },

    async updateCurrentUser(patch: ProfilePatch): Promise<Session> {
      // Mock mode has no server, so the "server" is the session itself: apply
      // the patch to the current user and publish. The HTTP adapter does the
      // same thing after a real `PATCH /auth/me`, so the page behaves
      // identically in both modes.
      if (!currentSession) {
        throw new Error("There is no signed-in user to update.");
      }
      nextGeneration();
      currentSession = {
        ...currentSession,
        user: {
          ...applyProfilePatch(currentSession.user, patch),
          updatedAt: new Date().toISOString(),
        },
      };
      publish();
      return currentSession;
    },

    async signOut(): Promise<void> {
      currentSession = null;
      publish();
    },

    currentToken(): string | null {
      return currentSession?.token ?? null;
    },

    subscribe(listener: (session: Session | null) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setRole(role: Role): void {
      // GUARD AGAINST RECURSION: `publish()` notifies the AuthContext
      // subscriber, which calls `setCurrentRole` → `setMockRole` → `publish()`
      // … forever. The subscriber's role is always already the role we are
      // about to set (it is driven by the same session), so publishing when
      // the role is unchanged would only feed the loop. Publishing only on an
      // ACTUAL change breaks the cycle without losing the one notification the
      // subscriber needs.
      if (!currentSession) return;
      if (currentSession.user.role === role) return;
      currentSession = {
        ...currentSession,
        user: mockUserFor(role),
      };
      publish();
    },
  };
}

/**
 * The tenant mock session.
 */
export const mockAuthSession = createMockAuthSession();

/**
 * A SECOND, INDEPENDENT mock session for the superadmin surface.
 *
 * WHY THIS IS A SEPARATE INSTANCE AND NOT THE SAME OBJECT: the tenant and
 * superadmin ports are two distinct identities (separate token families,
 * separate identity tables — `app/core/deps.py:49-83,109-183`). The mock
 * adapter keeps its session in per-instance state, so handing the SAME object
 * to both ports would make the tenant login and the superadmin login overwrite
 * each other's session — exactly the conflation the two-port split exists to
 * prevent.
 *
 * The behaviour is identical to `mockAuthSession` (the mock has no notion of
 * "which surface" — the role picker decides), but the STATE is separate.
 */
export const mockSuperadminSession = createMockAuthSession();

/**
 * Set the ambient role and, if a session is live, re-issue it so subscribers
 * observe the change. Called by the sandbox role switcher, which previously
 * mutated the AppContext state directly.
 */
export function setMockRole(role: Role): void {
  writeRoleOverride(role);
  mockAuthSession.setRole(role);
  mockSuperadminSession.setRole(role);
}