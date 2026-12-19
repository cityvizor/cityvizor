import { assertRequestPermission, identityScope } from "@/auth/session";
import { getAuthContext, refreshAuth } from "@/auth/auth-store";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

async function safeFetch(url: URL, init: RequestInit): Promise<Response> {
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

async function send(
  path: string,
  { expectedAccountId, ...init }: RequestInit & { expectedAccountId?: number },
) {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/"))
    throw new Error("Nepovolená adresa API.");
  const { pathname } = url;
  const authRoute =
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/account/upgrade-password" ||
    pathname === "/api/account/me" ||
    pathname.startsWith("/api/account/invitations/") ||
    pathname === "/api/public/features/auth";
  const protectedRoute =
    pathname.startsWith("/api/admin/") ||
    pathname.startsWith("/api/import/profiles/");
  const auth = getAuthContext();
  if (
    expectedAccountId !== undefined &&
    auth.identity?.id !== expectedAccountId
  )
    throw new Error(
      "Přihlášený účet se změnil. Otevřete nastavení účtu znovu.",
    );
  const headers = new Headers(init.headers);
  const write = !["GET", "HEAD", "OPTIONS"].includes(
    (init.method ?? "GET").toUpperCase(),
  );
  if (!authRoute) {
    assertRequestPermission(pathname, auth.identity);

    if ((write || protectedRoute) && auth.csrfToken)
      headers.set("X-CSRF-Token", auth.csrfToken);
  }
  if (init.body && !(init.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const signal = protectedRoute
    ? init.signal
      ? AbortSignal.any([init.signal, auth.scope])
      : auth.scope
    : init.signal;
  const response = await safeFetch(url, { ...init, headers, signal });
  const text = await response.text();
  if (
    protectedRoute &&
    (auth.scope.aborted ||
      identityScope(auth.identity) !== identityScope(getAuthContext().identity))
  )
    throw new Error(
      "Přihlášený účet se během požadavku změnil. Před opakováním ověřte stav.",
    );
  if (!response.ok) {
    if (protectedRoute && (response.status === 401 || response.status === 403))
      void refreshAuth();
    let code: string | undefined;
    if (response.headers.get("Content-Type")?.includes("application/json")) {
      try {
        const payload = JSON.parse(text);
        if (typeof payload?.code === "string") code = payload.code;
      } catch {
        // Keep the HTTP status when the proxy returns an invalid body.
      }
    }
    throw new ApiError(
      response.status,
      response.status === 413
        ? "Soubor překračuje limit proxy 10 MiB."
        : response.status === 401
          ? "Přihlášení vypršelo nebo se nezdařilo."
          : response.status === 403
            ? "K této operaci nemáte oprávnění."
            : authRoute
              ? "Požadavek se nepodařilo dokončit (HTTP " +
                response.status +
                ")."
              : "Požadavek selhal (HTTP " +
                response.status +
                "). " +
                (text.startsWith("<") ? "Chyba proxy." : text.slice(0, 350)),
      code,
    );
  }
  return { response, text };
}

export async function request<T = undefined>(
  path: string,
  init: RequestInit & { expectedAccountId?: number } = {},
  kind: "json" | "text" = "json",
): Promise<T> {
  const { text } = await send(path, init);
  return (kind === "text" ? text : text ? JSON.parse(text) : undefined) as T;
}

export const json = (method: string, data?: unknown): RequestInit => ({
  method,
  body: data === undefined ? undefined : JSON.stringify(data),
});

export async function create<T>(entity: "profiles", data: unknown): Promise<T> {
  const { response } = await send("/api/admin/" + entity, json("POST", data));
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
