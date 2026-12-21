import { useSyncExternalStore } from "react";
import { identityScope } from "./session";
import type { Identity } from "@/api/types";
import { request, ApiError, json } from "@/api/http";
import { queryClient } from "@/app/providers";

type AuthMode = "session" | "unavailable";
type AuthConfig = { reactAdmin: boolean; authReady: boolean };
type AccountSession = Identity & { csrfToken: string; sessionMarker: string };
const changeKey = "cityvizor-auth-change";
const logoutKey = "cityvizor-auth-logout";
let mode: AuthMode = "unavailable";
let current: Identity | null = null;
let csrfToken: string | undefined;
let sessionMarker: string | undefined;
let signature = "";

let scope = new AbortController();
let refreshing:
  | { controller: AbortController; promise: Promise<AuthConfig | undefined> }
  | undefined;
const listeners = new Set<() => void>();
function setIdentity(next: Identity | null, csrf?: string, marker?: string) {
  const nextSignature = identityScope(next);
  const scopeChanged =
    signature !== nextSignature ||
    csrfToken !== csrf ||
    sessionMarker !== marker;
  if (
    !scopeChanged &&
    current?.name === next?.name &&
    current?.email === next?.email &&
    current?.mfaEnabled === next?.mfaEnabled
  )
    return;

  current = next;
  csrfToken = csrf;
  sessionMarker = marker;
  if (scopeChanged) {
    signature = nextSignature;
    scope.abort();
    scope = new AbortController();
    void queryClient.cancelQueries();
    queryClient.clear();
  }
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function useIdentity() {
  return useSyncExternalStore(subscribe, () => current);
}
export function useAuthMode() {
  return useSyncExternalStore(subscribe, () => mode);
}
export function getAuthContext() {
  return { csrfToken, identity: current, scope: scope.signal };
}

export function refreshAuth(restart = false) {
  if (refreshing && !restart) return refreshing.promise;
  refreshing?.controller.abort();
  const controller = new AbortController();
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(6000),
  ]);
  const promise = (async () => {
    try {
      const state = await request<AuthConfig>("/api/public/features/auth", {
        signal,
        cache: "no-store",
      });
      signal.throwIfAborted();
      if (!state.reactAdmin) {
        mode = "unavailable";
        setIdentity(null);
        window.location.replace("/login");
        return state;
      }
      if (!state.authReady) {
        mode = "unavailable";
        setIdentity(null);
        listeners.forEach((fn) => fn());
        return state;
      }
      if (mode !== "session") {
        mode = "session";
        listeners.forEach((fn) => fn());
      }
      try {
        const {
          csrfToken: csrf,
          sessionMarker: marker,
          ...identity
        } = await request<AccountSession>("/api/account/me", {
          cache: "no-store",
          signal,
        });
        signal.throwIfAborted();
        setIdentity(identity, csrf, marker);
      } catch (error) {
        if (
          !signal.aborted &&
          error instanceof ApiError &&
          error.status === 401
        )
          setIdentity(null);
      }
      return state;
    } catch {
      return undefined;
    } finally {
      if (refreshing?.controller === controller) refreshing = undefined;
    }
  })();
  refreshing = { controller, promise };
  return promise;
}

export function authPost<T = undefined>(path: string, data?: object) {
  return request<T>("/api/auth/" + path, {
    ...json("POST", data),
    headers: csrfToken ? { "X-CSRF-Token": csrfToken } : undefined,
  });
}
function announceSessionChange() {
  localStorage.setItem(changeKey, crypto.randomUUID());
}
export async function syncSession() {
  announceSessionChange();
  await refreshAuth(true);
}
export async function finishSessionChange() {
  await syncSession();
  if (!current) throw new Error("Přihlášení se nepodařilo potvrdit.");
}
export const hasRole = (role: string) => current?.roles.includes(role) === true;
export const canManageProfile = (id: number) =>
  hasRole("admin") ||
  (hasRole("profile-admin") && current?.managedProfiles.includes(id) === true);
export const hasAccess = () => hasRole("admin") || hasRole("profile-admin");
function clearSession(marker: string) {
  if (sessionMarker === marker) setIdentity(null);
  localStorage.setItem(logoutKey, marker);
}

export async function finishSelfDeletion(id: number) {
  if (current?.id === id && sessionMarker) clearSession(sessionMarker);
  await refreshAuth(true);
}

export async function logout() {
  const binding = csrfToken;
  const marker = sessionMarker;
  if (mode !== "session" || !binding || !marker) return;
  try {
    await request("/api/auth/sign-out", {
      ...json("POST", {}),
      headers: { "X-CSRF-Token": binding },
    });
    clearSession(marker);
    await refreshAuth(true);
  } catch (error) {
    await refreshAuth(true);
    throw error;
  }
}
export async function login(username: string, password: string) {
  if (mode === "session") {
    const result = await authPost<{ twoFactorRedirect?: boolean }>(
      "sign-in/email",
      {
        email: username,
        password,
      },
    );
    if (result.twoFactorRedirect) return "mfa" as const;
    await finishSessionChange();
    return;
  }
  throw new Error("Přihlašování je momentálně nedostupné.");
}
const storageListener = (e: StorageEvent) => {
  if (e.key === logoutKey && e.newValue) {
    if (mode === "session" && sessionMarker === e.newValue) setIdentity(null);
    void refreshAuth(true);
  } else if (e.key === changeKey || e.key === null) {
    void refreshAuth(true);
  }
};
const focusListener = () => {
  void refreshAuth();
};
window.addEventListener("storage", storageListener);
window.addEventListener("focus", focusListener);
const refreshTimer = setInterval(focusListener, 60000);

if (import.meta.hot)
  import.meta.hot.dispose(() => {
    clearInterval(refreshTimer);

    window.removeEventListener("storage", storageListener);
    window.removeEventListener("focus", focusListener);
  });
