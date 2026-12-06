import knex, { Knex } from "knex";
import { Request, Response } from "express";
import knexConfig from "../src/config/knexfile";
import { AdminMonitoringRouter } from "../src/routers/admin/monitoring";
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
describeWithDatabase("global admin monitoring on isolated PostgreSQL", () => {
  let connection: Knex;
  beforeAll(async () => {
    connection = knex({
      ...knexConfig,
      connection: process.env.TEST_DATABASE_URL,
    });
    mockDb = await connection.transaction();
    const year = new Date().getFullYear();
    await mockDb.raw(`
      CREATE SCHEMA app;
      CREATE TABLE app.profiles (id int PRIMARY KEY, name text, type text, status text);
      CREATE TABLE app.years (profile_id int, year int, validity date);
      CREATE TABLE app.users (id int PRIMARY KEY, login text, name text, role text, last_login timestamp);
      CREATE TABLE app.imports (id int PRIMARY KEY, profile_id int, year int, status text,
        created timestamp, started timestamp, finished timestamp, validity date, warning_count int,
        format text, logs text, error text);
      INSERT INTO app.profiles VALUES
        (1, 'Obec', 'municipality', 'visible'), (2, 'Škola', 'pbo', 'pending'),
        (3, 'Externí', 'external', 'visible');
      INSERT INTO app.years VALUES (1, ${year}, CURRENT_DATE);
      INSERT INTO app.users (id, login, role, last_login) VALUES
        (1, 'active', 'admin', CURRENT_DATE), (2, 'never', 'profile-admin', NULL),
        (3, 'no-role', NULL, CURRENT_DATE);
      INSERT INTO app.imports (id, profile_id, year, status, created, logs, error) VALUES
        (1, 1, 2026, 'error', '2026-01-01', 'old log', 'old error'),
        (2, 1, 2026, 'success', '2026-01-02', NULL, NULL),
        (3, 2, 2026, 'error', '2026-01-02', '<script>plain text</script>', 'bad input'),
        (4, 2, 2025, 'pending', '2026-01-03', NULL, NULL);
      INSERT INTO app.imports (id, profile_id, year, status, created)
      SELECT id, 1, 2024, 'success', '2025-01-01' FROM generate_series(5, 26) AS id;
    `);
  });
  afterAll(async () => {
    await mockDb?.rollback();
    await connection?.destroy();
  });
  async function call(path: string, query = {}, params = {}) {
    const res = { json: jest.fn(), sendStatus: jest.fn() };
    await AdminMonitoringRouter.stack
      .find(layer => layer.route?.path === path)!
      .route!.stack[1].handle(
        { query, params } as Request,
        res as unknown as Response,
        error => {
          throw error;
        }
      );
    return res;
  }

  it("counts actionable profiles, accounts and latest failures", async () => {
    const { json } = await call("/overview");
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        missing: [{ id: 2, name: "Škola" }],
        preparing: [{ id: 2, name: "Škola" }],
        inactive: [
          expect.objectContaining({ id: 2 }),
          expect.objectContaining({ id: 3 }),
        ],
        failed: [expect.objectContaining({ id: 3 })],
      })
    );
  });

  it("paginates tied jobs and combines accent-insensitive search with latest status", async () => {
    const page = await call("/imports", { page: "99" });
    expect(page.json).toHaveBeenCalledWith({
      total: 26,
      page: 1,
      rows: [expect.objectContaining({ id: 5 })],
    });
    const filtered = await call("/imports", {
      q: "SKOLA",
      status: "error",
      latest: "true",
    });
    expect(filtered.json).toHaveBeenCalledWith({
      total: 1,
      page: 0,
      rows: [expect.objectContaining({ id: 3 })],
    });
    expect(filtered.json.mock.calls[0][0].rows[0]).not.toHaveProperty("logs");
    expect(filtered.json.mock.calls[0][0].rows[0]).not.toHaveProperty("error");
    expect((await call("/imports", { q: "%" })).json).toHaveBeenCalledWith({
      total: 0,
      page: 0,
      rows: [],
    });
  });

  it("returns raw log text in the detail and 404 for an unknown job", async () => {
    expect(
      (await call("/imports/:id", {}, { id: "3" })).json
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        profileName: "Škola",
        logs: "<script>plain text</script>",
      })
    );
    expect(
      (await call("/imports/:id", {}, { id: "999" })).sendStatus
    ).toHaveBeenCalledWith(404);
  });
});
