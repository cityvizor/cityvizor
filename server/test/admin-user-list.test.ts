import { Request, Response } from "express";
import { db } from "../src/db";
import { AdminUsersRouter } from "../src/routers/admin/users";
jest.mock("../src/db", () => ({ db: jest.fn() }));
const users = [
  { id: 11, role: "profile-admin", login: "spravce" },
  { id: 12, role: "admin", login: "admin" },
  { id: 13, role: null, login: "bez-role" },
  { id: 14, role: "profile-admin", login: "bez-profilu" },
];
const handler = AdminUsersRouter.stack.find(
  layer => layer.route?.path === "/" && layer.route.stack[0].method === "get"
)!.route!.stack[1].handle;
beforeEach(() => jest.clearAllMocks());
it("adds assigned profiles for administrators using one shared relation query", async () => {
  const relations = {
    join: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    whereIn: jest.fn().mockReturnThis(),
    orderBy: jest.fn(),
  };
  relations.orderBy.mockReturnValueOnce(relations).mockResolvedValueOnce([
    { userId: 11, id: 1, name: "Obec" },
    { userId: 11, id: 2, name: "Škola" },
  ]);
  (db as unknown as jest.Mock)
    .mockReturnValueOnce({ select: jest.fn().mockResolvedValue(users) })
    .mockReturnValueOnce(relations);
  const res = { json: jest.fn() } as unknown as Response;
  const next = jest.fn();
  await handler(
    { user: { roles: ["admin"] } } as unknown as Request,
    res,
    next
  );
  expect(next).not.toHaveBeenCalled();
  expect(db).toHaveBeenCalledTimes(2);
  expect(relations.whereIn).toHaveBeenCalledWith("up.userId", [11, 14]);
  expect(res.json).toHaveBeenCalledWith([
    {
      ...users[0],
      managedProfiles: [
        { id: 1, name: "Obec" },
        { id: 2, name: "Škola" },
      ],
    },
    ...users.slice(1).map(user => ({ ...user, managedProfiles: [] })),
  ]);
});
it("keeps the existing users:list response for a profile administrator", async () => {
  (db as unknown as jest.Mock).mockReturnValue({
    select: jest.fn().mockResolvedValue(users),
  });
  const res = { json: jest.fn() } as unknown as Response;
  await handler(
    { user: { roles: ["profile-admin"] } } as unknown as Request,
    res,
    jest.fn()
  );
  expect(db).toHaveBeenCalledTimes(1);
  expect(res.json).toHaveBeenCalledWith(users);
});
