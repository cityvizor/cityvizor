import { useSyncExternalStore } from "react";
import { decodeIdentity as decode, identityScope } from "./session";
import type { Identity } from "@/api/types";
import { request, ApiError, json } from "@/api/http";
import { queryClient } from "@/app/providers";
let current: Identity | null = null;
let signature = "";
let generation = 0;
const listeners = new Set<() => void>();
let renewing: Promise<void> | null = null;
export function refreshFromStorage() {
  const next = decode(localStorage.getItem("id_token"));
  const nextSignature = identityScope(next);
  const scopeChanged = signature !== nextSignature;
  if (
    !scopeChanged &&
    current?.name === next?.name &&
    current?.email === next?.email
  )
    return;

  current = next;
  if (scopeChanged) {
    generation++;
    signature = nextSignature;
    void queryClient.cancelQueries();
    queryClient.clear();
  }
  listeners.forEach((fn) => fn());
}
export function useIdentity() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => current,
  );
}
export const hasRole = (role: string) => current?.roles.includes(role) === true;
export const canManageProfile = (id: number) =>
  hasRole("admin") ||
  (hasRole("profile-admin") && current?.managedProfiles.includes(id) === true);
export const hasAccess = () => hasRole("admin") || hasRole("profile-admin");
export function logout() {
  generation++;
  localStorage.removeItem("id_token");
  refreshFromStorage();
}
export async function login(username: string, password: string) {
  const attempt = ++generation;
  let token: string;
  try {
    token = await request<string>(
      "/api/account/login",
      json("POST", { username, password }),
      "text",
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 401)
      throw new Error("Přihlášení se nezdařilo. Zkontrolujte login a heslo.", {
        cause: error,
      });
    throw error;
  }
  if (attempt !== generation)
    throw new Error("Přihlášení bylo mezitím zrušeno.");
  const identity = decode(token);
  if (!identity) throw new Error("Server nevrátil platnou identitu.");
  localStorage.setItem("id_token", token);
  refreshFromStorage();
}
export function renew() {
  if (renewing) return renewing;
  const start = localStorage.getItem("id_token");
  const startedGeneration = generation;
  if (!decode(start)) return Promise.resolve();
  renewing = (async () => {
    try {
      const token = await request<string>(
        "/api/account/login/renew",
        {},
        "text",
      );
      if (
        localStorage.getItem("id_token") === start &&
        generation === startedGeneration &&
        decode(token)
      ) {
        localStorage.setItem("id_token", token);
        refreshFromStorage();
      }
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status === 401 &&
        localStorage.getItem("id_token") === start &&
        generation === startedGeneration
      )
        logout();
    } finally {
      renewing = null;
    }
  })();
  return renewing;
}
refreshFromStorage();
const storageListener = (e: StorageEvent) => {
  if (e.key === "id_token" || e.key === null) refreshFromStorage();
};
window.addEventListener("storage", storageListener);
window.addEventListener("focus", refreshFromStorage);
const refreshTimer = setInterval(refreshFromStorage, 60000);
const renewTimer = setInterval(() => void renew(), 1800000);
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    clearInterval(refreshTimer);
    clearInterval(renewTimer);
    window.removeEventListener("storage", storageListener);
    window.removeEventListener("focus", refreshFromStorage);
  });
