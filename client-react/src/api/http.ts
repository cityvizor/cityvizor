import {
  decodeIdentity,
  identityScope,
  assertRequestPermission,
} from "@/auth/session";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function safeFetch(
  url: URL | string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(
      0,
      "Síťové spojení selhalo. Výsledek operace není potvrzený; před opakováním obnovte seznam nebo historii.",
    );
  }
}
export async function request<T = undefined>(
  path: string,
  {
    expectedAccountId,
    ...init
  }: RequestInit & { expectedAccountId?: number } = {},
  kind: "json" | "text" = "json",
): Promise<T> {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/"))
    throw new Error("Nepovolená adresa API.");
  const headers = new Headers(init.headers);
  const token =
    path === "/api/account/login" ? null : localStorage.getItem("id_token");
  const identity = decodeIdentity(token);
  if (expectedAccountId !== undefined && identity?.id !== expectedAccountId)
    throw new Error(
      "Přihlášený účet se změnil. Otevřete nastavení účtu znovu.",
    );
  const scope = identityScope(identity);
  assertRequestPermission(url.pathname, identity);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (init.body && !(init.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const response = await safeFetch(url, { ...init, headers });
  const text = await response.text();
  if (
    !url.pathname.startsWith("/api/account/") &&
    scope !== identityScope(decodeIdentity(localStorage.getItem("id_token")))
  )
    throw new Error(
      "Přihlášený účet se během požadavku změnil. Výsledek nebyl převzat do nového účtu.",
    );
  if (!response.ok)
    throw new ApiError(
      response.status,
      response.status === 413
        ? "Soubor překračuje limit proxy 10 MiB."
        : response.status === 401 || response.status === 403
          ? "Přístup byl zamítnut. Ověřte oprávnění nebo se přihlaste znovu."
          : "Požadavek selhal (HTTP " +
            response.status +
            "). " +
            (text.startsWith("<") ? "Chyba proxy." : text.slice(0, 350)),
    );
  return (kind === "text" ? text : text ? JSON.parse(text) : undefined) as T;
}
export const json = (method: string, data?: unknown): RequestInit => ({
  method,
  body: data === undefined ? undefined : JSON.stringify(data),
});
export async function create<T>(
  entity: "profiles" | "users",
  data: unknown,
): Promise<T> {
  const token = localStorage.getItem("id_token");
  const scope = identityScope(decodeIdentity(token));
  assertRequestPermission("/api/admin/" + entity, decodeIdentity(token));
  const response = await safeFetch("/api/admin/" + entity, {
    ...json("POST", data),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
  });
  if (scope !== identityScope(decodeIdentity(localStorage.getItem("id_token"))))
    throw new Error("Účet se změnil. Před opakováním vytvoření ověřte seznam.");
  if (!response.ok)
    throw new ApiError(
      response.status,
      "Vytvoření se nepodařilo potvrdit (HTTP " +
        response.status +
        "). Před opakováním obnovte seznam.",
    );
  const raw = response.headers.get("Location");
  if (!raw) throw new Error("Chybí Location. Před opakováním obnovte seznam.");
  const url = new URL(raw.replace(/^\//, ""), location.origin + "/api/admin/");
  if (
    url.origin !== location.origin ||
    !new RegExp("^/api/admin/" + entity + "/[1-9]\\d*$").test(url.pathname)
  )
    throw new Error("Neplatná Location. Obnovte seznam.");
  return request<T>(url.pathname);
}
