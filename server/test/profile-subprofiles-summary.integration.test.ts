import knex, { Knex } from "knex";
import { Request, Response } from "express";
import knexConfig from "../src/config/knexfile";
import { AdminProfileSubprofilesSummaryRouter } from "../src/routers/admin/profile-subprofiles-summary";

jest.mock("../environment", () => ({ database: { client: "pg" } }));
jest.mock("../src/db", () => ({
  get db() {
    return mockDb;
  },
}));

let mockDb: Knex.Transaction;
const year = new Date().getFullYear();
const describeWithDatabase = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;
describeWithDatabase("subprofile summary on isolated PostgreSQL", () => {
  let connection: Knex;
  beforeAll(async () => {
    connection = knex({
      ...knexConfig,
      connection: process.env.TEST_DATABASE_URL,
    });
    mockDb = await connection.transaction();
    await mockDb.raw(`
      CREATE SCHEMA app;
      CREATE TABLE app.profiles (id int PRIMARY KEY, parent int, type text);
      CREATE TABLE app.years (profile_id int, year int, validity date, hidden boolean);
      INSERT INTO app.profiles VALUES
        (1, NULL, 'municipality'), (2, 1, 'pbo'), (3, 1, 'municipality'),
        (4, 1, 'external'), (5, 2, 'pbo'), (6, NULL, 'municipality');
      INSERT INTO app.years VALUES
        (2, ${year}, '${year}-01-01', true), (3, ${year}, NULL, false),
        (3, ${year - 1}, '${year - 1}-12-31', false), (5, ${year}, '${year}-01-01', false);
    `);
  });
  afterAll(async () => {
    await mockDb?.rollback();
    await connection?.destroy();
  });

  async function read(profile: string) {
    const res = { json: jest.fn(), sendStatus: jest.fn() };
    await AdminProfileSubprofilesSummaryRouter.stack[0].route!.stack[1].handle(
      { params: { profile } } as unknown as Request,
      res as unknown as Response,
      error => {
        throw error;
      }
    );
    return res;
  }

  it("counts current-year validity including hidden data for direct budget children", async () => {
    expect((await read("1")).json).toHaveBeenCalledWith({
      year,
      total: 3,
      budgetCount: 2,
      withData: 1,
      missingData: 1,
    });
    expect((await read("6")).json).toHaveBeenCalledWith({
      year,
      total: 0,
      budgetCount: 0,
      withData: 0,
      missingData: 0,
    });
    expect((await read("999")).sendStatus).toHaveBeenCalledWith(404);
  });
});
