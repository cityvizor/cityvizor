import { timingSafeEqual } from "crypto";
import { RequestHandler } from "express";
import { AuthRuntime } from "../auth/runtime";
import { isFeatureEnabled, REACT_ADMIN_FEATURE } from "../feature-flags";
import { loadAuthUser } from "./request-user";

export function loadCookieUser(
  auth: Pick<AuthRuntime, "origin" | "hasSession" | "getSession">
): RequestHandler {
  return async (req, res, next) => {
    // An Angular or importer Bearer must never fall back to a browser cookie.
    if (
      req.headers.authorization !== undefined ||
      req.user ||
      !(req.path === "/api/account/me" || req.get("X-CSRF-Token")) ||
      !auth.hasSession(req.headers) ||
      !(await isFeatureEnabled(REACT_ADMIN_FEATURE))
    )
      return next();

    const session = await auth.getSession(req.headers);
    if (!session) return next();
    const user = await loadAuthUser(session.userId);
    if (!user) return next();

    const write = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    const protectedRead =
      req.method !== "OPTIONS" &&
      /^\/api\/(?:admin|import\/profiles)(?:\/|$)/i.test(req.path);
    // Bind private React reads to the same cookie session as its /account/me response.
    if (write || protectedRead) {
      const expected = Buffer.from(session.csrfToken);
      const provided = Buffer.from(req.get("X-CSRF-Token") || "");
      if (
        (write && req.get("Origin") !== auth.origin) ||
        provided.length !== expected.length ||
        !timingSafeEqual(provided, expected)
      )
        return res.sendStatus(403);
    }

    res.set("Cache-Control", "private, no-store");
    req.csrfToken = session.csrfToken;
    res.locals.sessionMarker = session.sessionMarker;
    res.locals.mfaEnabled = session.mfaEnabled === true;
    res.locals.authUserId = session.userId;
    res.locals.sessionId = session.sessionId;
    req.user = { ...user, email: session.email };
    next();
  };
}
