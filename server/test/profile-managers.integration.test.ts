import knex, { Knex } from "knex";
import { Request, Response } from "express";
import knexConfig from "../src/config/knexfile";
import { AdminProfileManagersRouter } from "../src/routers/admin/profile-managers";

jest.mock("../environment", () => ({ database: { client: "pg" } }));
jest.mock("../src/db", () => ({
  get db() {
    return mockDb;
  },
}));

let mockDb: Knex.Transaction;
const describeWithDatabase = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;
describeWithDatabase("profile managers on isolated PostgreSQL", () => {
  let connection: Knex;
  beforeAll(async () => {
    connection = knex({
      ...knexConfig,
      connection: process.env.TEST_DATABASE_URL,
    });
    mockDb = await connection.transaction();
    await mockDb.raw(`
      CREATE SCHEMA app;
      CREATE TABLE app.profiles (id int PRIMARY KEY, parent int);
      CREATE TABLE app.users (id int PRIMARY KEY, login text, name text, email text, role text, password text);
      CREATE TABLE app.user_profiles (user_id int, profile_id int);
      INSERT INTO app.profiles VALUES (1, NULL), (2, 1), (3, NULL);
      INSERT INTO app.users VALUES
        (1, 'direct', 'Direct manager', NULL, 'profile-admin', 'fixture'),
        (2, 'child', 'Child manager', NULL, 'profile-admin', NULL),
        (3, 'admin', 'Global admin', NULL, 'admin', NULL);
      INSERT INTO app.user_profiles VALUES (1, 1), (2, 2), (3, 1);
    `);
  });
  afterAll(async () => {
    await mockDb?.rollback();
    await connection?.destroy();
  });

  async function read(profile: string) {
    const res = { json: jest.fn(), sendStatus: jest.fn() };
    await AdminProfileManagersRouter.stack[0].route!.stack[1].handle(
      { params: { profile } } as unknown as Request,
      res as unknown as Response,
      error => {
        throw error;
      }
    );
    return res;
  }

  it("returns public account fields for direct managers of the requested profile", async () => {
    expect((await read("1")).json).toHaveBeenCalledWith([
      {
        id: 1,
        login: "direct",
        name: "Direct manager",
        email: null,
        role: "profile-admin",
      },
    ]);
    expect((await read("3")).json).toHaveBeenCalledWith([]);
    expect((await read("999")).sendStatus).toHaveBeenCalledWith(404);
  });
});
