import "express-async-errors";
import express from "express";
import { Server } from "http";
import { AddressInfo } from "net";
import { performance } from "perf_hooks";
import bcrypt from "bcryptjs";
import acl from "express-dynacl";
import { expressjwt } from "express-jwt";
import jwt from "jsonwebtoken";
import knex, { Knex } from "knex";
import knexConfig from "../src/config/knexfile";
import { aclRoles } from "../src/config/roles";
import { loadRequestUser } from "../src/middleware/request-user";
import { AdminUsersRouter } from "../src/routers/admin/users";
import { AdminProfileImportTokenRouter } from "../src/routers/admin/profile-import-token";
import { AccountLoginRouter } from "../src/routers/account/login";

const mockSecret = "isolated-admin-permissions-test";
let mockDb: Knex.Transaction;
jest.mock("../environment", () => ({ database: { client: "pg" } }));
jest.mock("../src/config", () => ({
  jwt: {
    get secret() {
      return mockSecret;
    },
  },
}));
jest.mock("../src/db", () => ({
  get db() {
    return mockDb;
  },
}));

const describePg = process.env.TEST_DATABASE_URL ? describe : describe.skip;
describePg("account permissions with PostgreSQL", () => {
  let connection: Knex;
  let server: Server;
  let base: string;

  beforeAll(async () => {
    connection = knex({
      ...knexConfig,
      connection: process.env.TEST_DATABASE_URL,
    });
    mockDb = await connection.transaction();
    await mockDb.raw(`
      CREATE SCHEMA app;
      CREATE TABLE app.users (id int PRIMARY KEY, login text UNIQUE, name text,
        email text, role text, password text, last_login timestamptz);
      CREATE TABLE app.profiles (id int PRIMARY KEY, name text, token_code int DEFAULT 0);
      CREATE TABLE app.user_profiles (
        user_id int REFERENCES app.users ON DELETE CASCADE,
        profile_id int REFERENCES app.profiles, PRIMARY KEY (user_id, profile_id));
      INSERT INTO app.users (id, login, name, role) VALUES
        (1, 'admin', 'Admin', 'admin'), (2, 'manager', 'Manager', 'profile-admin');
      INSERT INTO app.profiles (id) VALUES (10), (20);
      INSERT INTO app.user_profiles VALUES (2, 10);
    `);
    await require("../migrations/20261207090000_user_access_version").up(
      mockDb
    );
    await mockDb("app.users").update({
      password: await bcrypt.hash("fixture-pass", 10),
    });

    const app = express();
    app.use(express.json());
    app.use(
      expressjwt({
        algorithms: ["HS256"],
        secret: mockSecret,
        credentialsRequired: false,
        requestProperty: "verifiedToken",
      })
    );
    app.use(loadRequestUser);
    acl.config({
      roles: aclRoles,
      defaultRoles: ["guest"],
      userRoles: req => [...(req.user?.roles || [])],
    });
    app.use("/api/admin/users", AdminUsersRouter);
    app.use(
      "/api/admin/profiles/:profile/import-token",
      AdminProfileImportTokenRouter
    );
    app.use("/api/account/login", AccountLoginRouter);
    app.get("/api/admin/profiles/:profile", acl("profiles:read"), (req, res) =>
      res.sendStatus(204)
    );
    app.post(
      "/api/import/profiles/:profile",
      acl("profile-accounting:write"),
      (req, res) => res.json(req.user.tokenCode)
    );
    server = await new Promise<Server>(resolve => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    if (server)
      await new Promise<void>(resolve => server.close(() => resolve()));
    await mockDb?.rollback();
    await connection?.destroy();
  });

  function request(
    path: string,
    method = "GET",
    token?: string,
    data?: unknown
  ) {
    return fetch(base + path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(data === undefined ? {} : { "content-type": "application/json" }),
      },
      body: JSON.stringify(data),
    });
  }

  const users = "/api/admin/users";
  const managerAccount = users + "/2";
  const profile = "/api/admin/profiles/";
  const login = "/api/account/login";
  const signed = (payload: object) => jwt.sign(payload, mockSecret);
  const signIn = (username: string, password = "fixture-pass") =>
    request(login, "POST", undefined, { username, password });
  const status = (response: Promise<Response>, expected = 401) =>
    expect(response).resolves.toMatchObject({ status: expected });

  it("uses current DB permissions and isolates import tokens", async () => {
    const manager = signed({ id: 2, accessVersion: 1, roles: ["admin"] });
    await status(request(users, "GET", manager));
    await status(
      request(managerAccount, "PATCH", manager, { name: "Changed" })
    );
    await status(request(managerAccount + "/profiles", "PUT", manager, [20]));
    await status(request(profile + "10", "GET", manager), 204);
    await mockDb("app.user_profiles").where({ userId: 2 }).delete();
    await status(request(profile + "10", "GET", manager));
    await mockDb("app.user_profiles").insert({ userId: 2, profileId: 10 });

    const importer = signed({
      roles: ["importer"],
      managedProfiles: [10],
      tokenCode: 0,
    });
    const importResponse = await request(
      "/api/import/profiles/10",
      "POST",
      importer
    );
    expect(await importResponse.json()).toBe(0);
    await status(request(profile + "10/import-token", "GET", importer));
  });

  it("makes account writes atomic and invalidates obsolete credentials", async () => {
    const admin = signed({ id: 1, accessVersion: 1 });
    const patch = (data: object) =>
      request(managerAccount, "PATCH", admin, data);

    const compare = jest.spyOn(bcrypt, "compare");
    try {
      const failures = await Promise.all([
        signIn("manag%"),
        signIn("manager", "wrong"),
      ]);
      await mockDb("app.users")
        .where({ id: 2 })
        .update({ loginAttempts: 10, loginAttemptWindow: mockDb.fn.now() });
      failures.push(await signIn("manager"));
      for (const response of failures) {
        expect(response.status).toBe(401);
        expect(await response.text()).toBe("Invalid login or password.");
      }
      expect(
        compare.mock.calls.map(([, hash]) => bcrypt.getRounds(hash))
      ).toEqual([10, 10, 10]);
    } finally {
      compare.mockRestore();
    }

    await status(request(users + "/1", "DELETE", admin), 409);
    await status(patch({ accessVersion: 50 }), 400);
    await status(patch({ name: "Changed", managedProfiles: [999] }), 400);
    const saved = await (await request(managerAccount, "GET", admin)).json();
    expect(saved).toMatchObject({
      name: "Manager",
      managedProfiles: [{ id: 10 }],
    });
    await status(
      patch({ password: "fixture-new", managedProfiles: [20] }),
      204
    );

    await status(
      request(login + "/renew", "GET", signed({ id: 2, accessVersion: 1 }))
    );
    await status(request(login + "/renew", "GET", signed({ id: 1 })));
    const fresh = await signIn("manager", "fixture-new");
    await status(request(profile + "20", "GET", await fresh.text()), 204);
  });

  it("limits total login work before bcrypt without blocking other API requests", async () => {
    let now = performance.now() + 2000;
    const clock = jest.spyOn(performance, "now").mockImplementation(() => now);
    let release!: () => void;
    const paused = new Promise<boolean>(resolve => {
      release = () => resolve(false);
    });
    let ready!: () => void;
    const started = new Promise<void>(resolve => {
      ready = resolve;
    });
    const compare = jest.spyOn(bcrypt, "compare").mockImplementation(() => {
      if (compare.mock.calls.length === 2) ready();
      return paused;
    });
    const pending = [signIn("missing-a"), signIn("missing-b")];
    try {
      await started;
      await status(signIn("missing-c"), 429);
      const admin = signed({ id: 1, accessVersion: 1 });
      await status(request(profile + "10", "GET", admin), 204);
      expect(compare).toHaveBeenCalledTimes(2);
      release();
      await Promise.all(pending.map(response => status(response)));

      for (let i = 0; i < 4; i++) await status(signIn("missing-c"));
      await status(signIn("missing-c"), 429);
      expect(compare).toHaveBeenCalledTimes(6);
      now += 250;
      await status(signIn("missing-c"));
    } finally {
      release();
      await Promise.allSettled(pending);
      compare.mockRestore();
      clock.mockRestore();
    }
  });
});
