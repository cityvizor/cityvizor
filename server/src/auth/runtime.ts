import { resolveLogin } from "./credentials";
import { IncomingHttpHeaders } from "http";
import { createRequire } from "module";
import { isIP } from "net";
import { Request, RequestHandler } from "express";
import config from "../config";
import environment from "../../environment";

export interface AuthSession {
  userId: string;
  email?: string;
  sessionId: string;
  csrfToken: string;
  sessionMarker: string;
  mfaEnabled?: boolean;
}

export interface AuthRuntime {
  origin: string;
  handle: RequestHandler;
  hasSession(headers: IncomingHttpHeaders): boolean;
  getSession(headers: IncomingHttpHeaders): Promise<AuthSession | undefined>;
  clientIp(req: Request): string | undefined;
  hashPassword(password: string): Promise<string>;
  sendRecoveryCode(email: string, code: string): Promise<boolean>;
  verifyPassword(input: { hash: string; password: string }): Promise<boolean>;
  sendInvitation(
    email: string,
    token: string,
    recovery: boolean
  ): Promise<boolean>;
}

export const passwordLimits = { minPasswordLength: 12, maxPasswordLength: 128 };

export async function initializeAuth(): Promise<AuthRuntime | undefined> {
  const { BETTER_AUTH_URL, BETTER_AUTH_SECRET, BETTER_AUTH_TRUSTED_PROXIES } =
    process.env;
  if (!BETTER_AUTH_URL && !BETTER_AUTH_SECRET) return;
  if (
    !BETTER_AUTH_URL ||
    !BETTER_AUTH_SECRET ||
    Buffer.byteLength(BETTER_AUTH_SECRET) < 32 ||
    BETTER_AUTH_SECRET === config.jwt.secret
  ) {
    throw new Error(
      "BETTER_AUTH_URL and a separate BETTER_AUTH_SECRET are required."
    );
  }
  const url = new URL(BETTER_AUTH_URL);
  const localHttp =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    BETTER_AUTH_URL !== url.origin ||
    (url.protocol !== "https:" && !localHttp)
  )
    throw new Error(
      "BETTER_AUTH_URL must be an HTTPS origin or a loopback HTTP origin."
    );
  const trustedProxies = (BETTER_AUTH_TRUSTED_PROXIES || "")
    .split(",")
    .map(address => address.trim())
    .filter(Boolean);
  if (trustedProxies.some(address => !isIP(address)))
    throw new Error("BETTER_AUTH_TRUSTED_PROXIES must contain IP addresses.");
  if (!localHttp && !trustedProxies.length)
    throw new Error(
      "An HTTPS auth origin requires BETTER_AUTH_TRUSTED_PROXIES."
    );

  const { smtp, port, user, password } = environment.email;
  const from = process.env.BETTER_AUTH_EMAIL_FROM || user;
  if (!smtp || !Number(port) || !from)
    throw new Error("Better Auth requires an SMTP host, port and sender.");

  // Keep the native ESM import outside the TypeScript CommonJS transform.
  const loadAuth = createRequire(__filename)("../../auth/load.cjs");
  const { createAuth } = await loadAuth();
  return createAuth({
    connection: environment.database,
    origin: url.origin,
    secret: BETTER_AUTH_SECRET,
    passwordLimits,
    resolveLogin,
    email: { host: smtp, port: Number(port), user, password, from },
    trustedProxies,
  });
}
