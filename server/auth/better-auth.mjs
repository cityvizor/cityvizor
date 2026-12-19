import { createHmac, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { getSessionCookie } from "better-auth/cookies";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { twoFactor } from "better-auth/plugins/two-factor";
import nodemailer from "nodemailer";
import pg from "pg";
import { createAuthIdentityLock } from "./auth-identity-lock.mjs";
import { rotateTotp } from "./totp-rotation.mjs";

const recoveryRoutes = new Set([
  "/two-factor/rotate-totp",
  "/two-factor/confirm-totp-rotation",
  "/two-factor/generate-backup-codes",
]);
const factorRoutes = new Set([
  "/two-factor/enable",
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  ...recoveryRoutes,
]);
const browserRoutes = new Set([
  "/sign-in/email",
  "/sign-out",
  "/request-password-reset",
  "/reset-password",
  "/change-password",
  ...factorRoutes,
]);
const basePath = "/api/auth";

export function createAuth({
  connection,
  origin,
  secret,
  passwordLimits,
  resolveLogin,
  email,
  trustedProxies,
}) {
  const secure = origin.startsWith("https:");
  const proxies = new BlockList();
  for (const address of trustedProxies)
    proxies.addAddress(address, isIP(address) === 6 ? "ipv6" : "ipv4");
  const clientIp = req => {
    const peer = req.socket.remoteAddress;
    const forwardedIp =
      peer &&
      proxies.check(peer, isIP(peer) === 6 ? "ipv6" : "ipv4") &&
      req.get("X-Cityvizor-Client-IP");
    const address = forwardedIp && isIP(forwardedIp) ? forwardedIp : peer;
    return address?.replace(/^::ffff:(?=\d)/i, "");
  };
  const transporter = nodemailer.createTransport({
    host: email.host,
    port: email.port,
    secure: email.port === 465,
    requireTLS: secure && email.port !== 465,
    ...(email.user ? { auth: { user: email.user, pass: email.password } } : {}),
  });
  const database = new pg.Pool({
    ...connection,
    options: "-c search_path=cityvizor_auth",
  });
  // Keep the lock checkout separate from Better Auth's queries while it holds the lock.
  const identityLock = createAuthIdentityLock(
    new pg.Pool({ ...connection, max: 8 })
  );
  const sessionBinding = token =>
    createHmac("sha256", secret)
      .update("cityvizor-csrf:")
      .update(token)
      .digest("base64url");
  function checkSessionBinding(header, token) {
    const expected = Buffer.from(sessionBinding(token));
    const provided = Buffer.from(header || "");
    if (
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    )
      throw APIError.fromStatus("FORBIDDEN", {
        code: "SESSION_CHANGED",
        message: "The active session has changed",
      });
  }
  async function activeAccount(userId) {
    const { rowCount } = await database.query(
      "SELECT 1 FROM app.users WHERE auth_user_id = $1 AND disabled_at IS NULL",
      [userId]
    );
    return rowCount > 0;
  }
  const send = async (to, subject, text) => {
    try {
      await transporter.sendMail({ from: email.from, to, subject, text });
      return true;
    } catch {
      // Transport errors may contain recipients or message contents.
      console.error("[AUTH] Could not deliver authentication email.");
      return false;
    }
  };
  const auth = betterAuth({
    appName: "Cityvizor",
    baseURL: origin,
    basePath,
    secret,
    database,
    telemetry: { enabled: false },
    trustedOrigins: [origin],
    advanced: {
      cookiePrefix: "cityvizor",
      useSecureCookies: secure,
      ipAddress: { ipAddressHeaders: ["x-cityvizor-auth-ip"] },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      // Invitations verify the mailbox at activation. Migrated logins have no recovery address until confirmed.
      ...passwordLimits,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 30 * 60,
      sendResetPassword: async ({ user, token }) => {
        if (!user.emailVerified || !(await activeAccount(user.id))) return;
        const url = new URL("/react/obnova-hesla", origin);
        url.hash = new URLSearchParams({ token }).toString();
        // Keep SMTP latency out of the public password reset response.
        void send(
          user.email,
          "Obnova hesla do Cityvizoru",
          `Nové heslo si nastavíte zde:\n${url}`
        );
      },
    },
    session: {
      expiresIn: 24 * 60 * 60,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      additionalFields: {
        mfaVerified: { type: "boolean", defaultValue: false, input: false },
      },
    },
    plugins: [twoFactor({ trustDeviceMaxAge: 0 })],
    databaseHooks: {
      session: {
        create: {
          before: async (session, ctx) => {
            if (
              (ctx?.path === "/sign-in/email" || factorRoutes.has(ctx?.path)) &&
              !identityLock.owns(session.userId)
            )
              return false;
            if (!(await activeAccount(session.userId)))
              throw APIError.fromStatus("UNAUTHORIZED", {
                code: "INVALID_EMAIL_OR_PASSWORD",
                message: "Invalid email or password",
              });
            return {
              data: {
                ...session,
                mfaVerified: false,
              },
            };
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async ctx => {
        if (ctx.path === "/sign-in/email") {
          const { email: login, password } = ctx.body ?? {};
          if (typeof login !== "string" || typeof password !== "string") return;
          const email = await resolveLogin(login, password, hashPassword);
          if (email === "upgrade")
            throw APIError.fromStatus("CONFLICT", {
              code: "LEGACY_PASSWORD_CHANGE",
              message: "Choose a new password",
            });
          if (email === "busy")
            throw APIError.fromStatus("TOO_MANY_REQUESTS", {
              code: "LOGIN_BUSY",
              message: "Try again later",
            });
          // Keep Better Auth's normal dummy hash path for an unknown identifier.
          ctx.body.email = email || "unknown@login.invalid";
        }
        // The credential trigger revokes every session. Do not mint a replacement.
        if (ctx.path === "/change-password" && ctx.body)
          ctx.body.revokeOtherSessions = false;
        return identityLock.before(ctx, checkSessionBinding);
      }),
      after: createAuthMiddleware(async ctx => {
        const verification =
          ctx.path === "/two-factor/verify-totp" ||
          ctx.path === "/two-factor/verify-backup-code";
        const signedIn = ctx.context.newSession;
        if (!verification || !signedIn) return;
        await database.query(
          `WITH verified AS (
              UPDATE cityvizor_auth.session SET "mfaVerified" = true
              WHERE id = $1 RETURNING "userId", "createdAt"
            )
            UPDATE app.users SET last_login = GREATEST(last_login, verified."createdAt")
            FROM verified WHERE auth_user_id = verified."userId"`,
          [signedIn.session.id]
        );
        if (ctx.path === "/two-factor/verify-backup-code") {
          await database.query(
            'UPDATE cityvizor_auth."user" SET recovery_tested_at = now() WHERE id = $1',
            [signedIn.user.id]
          );
        }
      }),
    },
    verification: { storeIdentifier: "hashed" },
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: {
        "/request-password-reset": { window: 60, max: 5 },
        "/reset-password": { window: 60, max: 10 },
      },
    },
  });
  const handler = toNodeHandler(request =>
    identityLock.run(async () => {
      const path = new URL(request.url).pathname
        .slice(basePath.length)
        .replace(/\/+$/, "");
      if (!recoveryRoutes.has(path)) return auth.handler(request);

      // Complete body I/O and identify the signed session before taking the lock.
      const buffered = new Request(request, {
        body: await request.arrayBuffer(),
      });
      const getSession = () =>
        auth.api.getSession({ headers: buffered.headers });
      const valid = session =>
        session?.user.twoFactorEnabled && session.session.mfaVerified;
      const initial = await getSession();
      if (!valid(initial))
        return Response.json({ code: "MFA_REQUIRED" }, { status: 403 });
      if (
        buffered.headers.get("X-CSRF-Token") !==
        sessionBinding(initial.session.token)
      )
        return Response.json({ code: "SESSION_CHANGED" }, { status: 403 });
      const client = await identityLock.lock(initial.user.id);
      if (!client)
        return Response.json(
          { code: "FACTOR_BUSY" },
          {
            status: 409,
            headers: { "Retry-After": "1" },
          }
        );
      const session = await getSession();
      if (!valid(session) || session.session.id !== initial.session.id)
        return Response.json({ code: "MFA_REQUIRED" }, { status: 403 });
      return rotateTotp(client, auth, buffered, path, session);
    })
  );
  return {
    origin,
    clientIp,
    hashPassword,
    verifyPassword,
    sendRecoveryCode(email, code) {
      return send(
        email,
        "Ověření e-mailu pro obnovu hesla v Cityvizoru",
        `Ověřovací kód je ${code}. Platí 15 minut. Pokud jste o něj nežádali, zprávu ignorujte.`
      );
    },
    sendInvitation(email, token, recovery) {
      const url = new URL("/react/pozvanka", origin);
      url.hash = new URLSearchParams({
        ...(recovery && { recovery: "1" }),
        token,
      }).toString();
      if (recovery)
        return send(
          email,
          "Obnova přístupu do Cityvizoru",
          `Správce požádal o obnovu vašeho přístupu. Odkaz platí 30 minut. Po nastavení nového hesla se přihlásíte pouze v nové administraci. Dvoufázové ověření zůstane zachované. Pokud jste o obnovu nežádali, odkaz nepoužívejte a kontaktujte správce.\n${url}`
        );
      return send(
        email,
        "Pozvánka do Cityvizoru",
        `E-mail ověříte a heslo nastavíte zde:\n${url}`
      );
    },
    hasSession(headers) {
      return (
        !!headers.cookie &&
        !!getSessionCookie(fromNodeHeaders(headers), {
          cookiePrefix: "cityvizor",
        })
      );
    },
    async handle(req, res) {
      const path = req.path.slice(basePath.length).replace(/\/+$/, "");
      const allowed = req.method === "POST" && browserRoutes.has(path);
      if (!allowed) return res.sendStatus(404);
      if (req.get("Origin") !== origin) return res.sendStatus(403);
      if (
        req.headers["transfer-encoding"] ||
        Number(req.headers["content-length"]) > 8192
      )
        return res.sendStatus(413);
      req.headers["x-cityvizor-auth-ip"] = clientIp(req);
      res.set("Cache-Control", "no-store");
      res.set("Referrer-Policy", "no-referrer");
      return handler(req, res);
    },
    async getSession(headers) {
      const result = await auth.api.getSession({
        headers: fromNodeHeaders(headers),
      });
      if (
        !result ||
        (result.user.twoFactorEnabled && !result.session.mfaVerified)
      )
        return;
      return {
        userId: result.user.id,
        email: result.user.emailVerified ? result.user.email : undefined,
        sessionId: result.session.id,
        csrfToken: sessionBinding(result.session.token),
        sessionMarker: createHmac("sha256", secret)
          .update("cityvizor-session-marker:")
          .update(result.session.token)
          .digest("base64url"),
        mfaEnabled: result.user.twoFactorEnabled === true,
      };
    },
  };
}
