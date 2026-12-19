import http from "http";
import express from "express";
import "express-async-errors";

/* DOTENV */
import dotenv from "dotenv";
dotenv.config();

/* CONFIG */
import config from "./config";

/* ROUTING */
import { recoveryEmailRouter } from "./routers/account/recovery-email";
import { Routers } from "./routers";
import {
  createInvitationAcceptanceRouter,
  createInvitationRouter,
} from "./routers/account/invitations";

/* MIDDLEWARE */
import { ErrorHandler } from "./middleware/error-handler";
import { loadRequestUser } from "./middleware/request-user";
import { loadCookieUser } from "./middleware/auth-session";
import { initializeAuth } from "./auth/runtime";
import { isFeatureEnabled, REACT_ADMIN_FEATURE } from "./feature-flags";
import bodyParser from "body-parser";

import * as acl from "express-dynacl";
import { ensureDirs } from "./file-storage";
import { dbConnect } from "./db";
import { Params } from "express-jwt";

(async () => {
  // init environment
  await ensureDirs();

  await dbConnect();
  console.log("Connected to the database.");

  // start the server

  /* SET UP ROUTING */
  const app = express();

  /* CORS FOR DEVELOPMENT */
  if (config.cors.enabled) {
    const cors = (await import("cors")).default;
    app.use(cors(config.cors));
    console.log(
      "[SERVER] CORS enabled" +
        (config.cors.origin ? " for origin " + config.cors.origin : "")
    );
  }

  // polyfill before express allows for async middleware
  await import("express-async-errors");

  if (config.server.compression) {
    const compression = await import("compression");
    app.use(compression());
  }

  const auth = await initializeAuth();
  app.locals.authReady = Boolean(auth);
  app.locals.authRuntime = auth;
  if (auth) {
    app.use(createInvitationAcceptanceRouter(auth));
    // The Better Auth Node handler reads the original request body stream.
    app.all("/api/auth/*", async (req, res, next) => {
      if (!(await isFeatureEnabled(REACT_ADMIN_FEATURE)))
        return res.sendStatus(404);
      return auth.handle(req, res, next);
    });
  }

  /* AUTHENTICATION */
  const { expressjwt: jwt } = await import("express-jwt");
  app.use("/api", jwt(config.jwt as Params), (err, req, res, next) =>
    err.code === "invalid_token" ? next() : next(err)
  );
  app.use(loadRequestUser());
  if (auth) app.use(loadCookieUser(auth));

  /* ACCESS CONTROL */
  const aclOptions = {
    roles: config.acl.roles,
    defaultRoles: ["guest"],
    userRoles: req => [...(req.user?.roles || [])],
    unauthorized: (req, res) => res.sendStatus(req.csrfToken ? 403 : 401),
    logConsole: true,
  };
  acl.config(aclOptions);

  if (auth) app.use(createInvitationRouter(auth), recoveryEmailRouter(auth));

  // parse body
  app.use(bodyParser.json({})); // support json encoded bodies
  app.use(
    bodyParser.urlencoded({
      extended: true,
      limit: "10000kb",
    })
  ); // support urlencoded bodies

  /* ROUTING */
  app.use(Routers);

  // error handling
  app.use(ErrorHandler);

  /* SET UP SERVER */
  const host = config.server.host || "127.0.0.1";
  const port = config.server.port || 80;

  http.createServer(app).listen(port, host, () => {
    console.log("[SERVER] Listening on " + host + ":" + port + "!");
  });
})();
