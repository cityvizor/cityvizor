import { Request, Response } from "express";
import acl from "express-dynacl";
import { aclRoles } from "../src/config/roles";
import { db } from "../src/db";
import { AdminMonitoringRouter } from "../src/routers/admin/monitoring";
import { AdminProfileManagersRouter } from "../src/routers/admin/profile-managers";
import { AdminProfileSubprofilesSummaryRouter } from "../src/routers/admin/profile-subprofiles-summary";

jest.mock("../src/db", () => ({ db: jest.fn() }));

beforeAll(() =>
  acl.config({ roles: aclRoles, userRoles: req => req.user?.roles || [] })
);

const routes = [
  ...AdminMonitoringRouter.stack.map(layer => layer.route!),
  AdminProfileManagersRouter.stack[0].route!,
  AdminProfileSubprofilesSummaryRouter.stack[0].route!,
];

it("limits monitoring to admins and profile reads to explicitly assigned managers", async () => {
  for (const route of routes) {
    for (const [role, managedProfiles, allowed] of [
      ["admin", [], true],
      ["profile-admin", [1], route.path === "/"],
      ["profile-admin", [2], false],
      ["importer", [1], false],
      ["user", [1], false],
    ] as const) {
      const sendStatus = jest.fn();
      const next = jest.fn();
      await route.stack[0].handle(
        {
          user: { roles: [role], managedProfiles },
          params: { profile: "1" },
        } as unknown as Request,
        { sendStatus } as unknown as Response,
        next
      );
      expect(next).toHaveBeenCalledTimes(allowed ? 1 : 0);
      if (!allowed) expect(sendStatus).toHaveBeenCalledWith(401);
    }
  }
});

it("rejects malformed filters and IDs before querying PostgreSQL", async () => {
  for (const route of routes.filter(route => route.path !== "/overview")) {
    const sendStatus = jest.fn();
    await route.stack[1].handle(
      {
        query: { q: ["obec", "škola"] },
        params: { id: "1.5", profile: "2147483648" },
      } as unknown as Request,
      { sendStatus } as unknown as Response,
      jest.fn()
    );
    expect(sendStatus).toHaveBeenCalledWith(400);
  }
  expect(db).not.toHaveBeenCalled();
});
