import { AsyncLocalStorage } from "node:async_hooks";
import { APIError, getAuthoritativeSessionFromCtx } from "better-auth/api";

const verificationRoutes = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]);

export function createAuthIdentityLock(pool) {
  const requests = new AsyncLocalStorage();

  async function run(operation) {
    const state = {};
    return requests.run(state, async () => {
      try {
        const response = await operation();
        await state.client?.query("COMMIT");
        return response;
      } catch (error) {
        await state.client?.query("ROLLBACK");
        throw error;
      } finally {
        state.client?.release();
      }
    });
  }

  async function lock(userId) {
    const state = requests.getStore();
    const client = await pool.connect();
    state.client = client;
    await client.query("BEGIN");
    const {
      rows: [{ acquired }],
    } = await client.query(
      "SELECT cityvizor_auth.try_identity_lock($1) AS acquired",
      [userId]
    );
    if (!acquired) return;
    state.userId = userId;
    return client;
  }

  async function lockForRequest(ctx, userId) {
    const client = await lock(userId);
    if (!client) {
      ctx.setHeader("Retry-After", "1");
      throw APIError.fromStatus("CONFLICT", {
        code: "FACTOR_BUSY",
        message: "Retry the authentication operation",
      });
    }
    return client;
  }

  async function before(ctx, checkSessionBinding) {
    const adapter = ctx.context.internalAdapter;
    if (ctx.path === "/sign-out") {
      const token = await ctx.getSignedCookie(
        ctx.context.authCookies.sessionToken.name,
        ctx.context.secret
      );
      const current = token && (await adapter.findSession(token));
      if (
        current &&
        new Date(current.session.expiresAt).getTime() > Date.now()
      ) {
        checkSessionBinding(ctx.headers?.get("X-CSRF-Token"), token);
        const client = await lockForRequest(ctx, current.user.id);
        await client.query(
          "DELETE FROM cityvizor_auth.session WHERE token = $1",
          [token]
        );
      }
      // A late response must not clear a cookie issued by a newer sign-in.
      return ctx.json({ success: true });
    }
    let userId;
    if (ctx.path === "/sign-in/email") {
      const email = ctx.body?.email;
      // Let Better Auth keep its normal invalid-credential response and dummy hash.
      if (typeof email !== "string") return;
      userId = (await adapter.findUserByEmail(email.toLowerCase()))?.user.id;
      if (!userId) return;
    } else if (ctx.path === "/reset-password") {
      const token = ctx.body?.token || ctx.query?.token;
      const reset =
        typeof token === "string" &&
        token &&
        (await adapter.findVerificationValue(`reset-password:${token}`));
      if (!reset || new Date(reset.expiresAt).getTime() <= Date.now()) {
        throw APIError.fromStatus("BAD_REQUEST", {
          code: "INVALID_TOKEN",
          message: "Invalid token",
        });
      }
      userId = reset.value;
    } else if (
      ctx.path === "/change-password" ||
      ctx.path === "/two-factor/enable" ||
      verificationRoutes.has(ctx.path)
    ) {
      const current = await getAuthoritativeSessionFromCtx(ctx);
      userId = current?.user.id;
      if (
        ctx.path === "/change-password" ||
        ctx.path === "/two-factor/enable"
      ) {
        if (
          !current ||
          (current.user.twoFactorEnabled && !current.session.mfaVerified)
        )
          throw APIError.fromStatus("UNAUTHORIZED", {
            code: "SESSION_REQUIRED",
            message: "Sign in again",
          });
        checkSessionBinding(
          ctx.headers?.get("X-CSRF-Token"),
          current.session.token
        );
      }
      if (verificationRoutes.has(ctx.path)) {
        // Resolve the pinned plugin's challenge using its signed cookie and store.
        const cookie = ctx.context.createAuthCookie("two_factor");
        const identifier = await ctx.getSignedCookie(
          cookie.name,
          ctx.context.secret
        );
        const challenge =
          identifier && (await adapter.findVerificationValue(identifier));
        if (challenge && new Date(challenge.expiresAt).getTime() > Date.now()) {
          if (userId && userId !== challenge.value)
            throw APIError.fromStatus("UNAUTHORIZED", {
              code: "MFA_CONTEXT_REQUIRED",
              message: "Restart sign-in before switching accounts",
            });
          userId ??= challenge.value;
        }
      }
      if (!userId) {
        throw APIError.fromStatus("UNAUTHORIZED", {
          code: "MFA_CONTEXT_REQUIRED",
          message: "A signed session or challenge is required",
        });
      }
    } else {
      return;
    }

    const client = await lockForRequest(ctx, userId);
    if (ctx.path === "/reset-password") {
      const { rowCount } = await client.query(
        "SELECT 1 FROM app.users WHERE auth_user_id = $1 AND disabled_at IS NULL",
        [userId]
      );
      if (!rowCount) {
        throw APIError.fromStatus("BAD_REQUEST", {
          code: "INVALID_TOKEN",
          message: "Invalid token",
        });
      }
    }
  }

  return {
    run,
    lock,
    before,
    owns: userId => requests.getStore()?.userId === userId,
  };
}
