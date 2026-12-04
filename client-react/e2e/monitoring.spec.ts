import { test, expect, token } from "./fixtures";
import type { Page } from "@playwright/test";
const year = new Date().getFullYear();
const jobs = Array.from({ length: 32 }, (_, i) => ({
  id: 100 - i,
  profileId: i % 2 ? 2 : 1,
  profileName:
    i === 31 ? "Vzdálená obec" : i % 2 ? "Mateřská škola" : "Brno – Medlánky",
  year,
  status: i === 0 ? "error" : i === 1 ? "processing" : "success",
  created: "2026-11-28T09:00:00Z",
  started: "2026-11-28T09:00:01Z",
  finished: i === 1 ? null : "2026-11-28T09:01:10Z",
  format: "cityvizor",
  warningCount: i === 0 ? 2 : 0,
}));
async function mockMonitoring(page: Page) {
  const calls: string[] = [];
  await page.route(
    /\/api\/admin\/(overview|imports)(?:[/?]|$)/,
    async (route) => {
      const url = new URL(route.request().url());
      calls.push(url.pathname + url.search);
      let data: unknown;
      if (url.pathname.endsWith("/overview"))
        data = {
          year,
          missing: [{ id: 2, name: "Mateřská škola" }],
          preparing: [{ id: 3, name: "Nový profil" }],
          inactive: [
            {
              id: 11,
              login: "novy-spravce",
              role: "profile-admin",
              lastLogin: null,
            },
          ],
          failed: [jobs[0]],
          recent: jobs.slice(0, 6),
        };
      else if (/\/imports\/\d+$/.test(url.pathname))
        data = {
          ...jobs.find((j) => j.id === Number(url.pathname.split("/").pop())),
          logs: "<script>window.fixtureExecuted=true</script>\nChyba na řádku 42.",
          error: "Neplatný soubor",
        };
      else {
        const status = url.searchParams.get("status"),
          size = Number(url.searchParams.get("size") || 25),
          page = Number(url.searchParams.get("page") || 0);
        const name = (url.searchParams.get("q") || "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        const rows = jobs.filter(
          (j) =>
            j.profileName
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .toLowerCase()
              .includes(name) &&
            (!status ||
              status === "all" ||
              (status === "running"
                ? ["pending", "processing"].includes(j.status)
                : j.status === status)),
        );
        data = {
          rows: rows.slice(page * size, (page + 1) * size),
          total: rows.length,
          page,
        };
      }
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    },
  );
  return calls;
}
test("globální Přehled, souhrny, filtry importů, stránkování a textový log", async ({
  page,
}) => {
  const calls = await mockMonitoring(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/react/admin/prehled");
  await expect(
    page.getByRole("link", { name: /Profily bez dat/ }),
  ).toContainText("1");
  await page.getByRole("link", { name: /Chybné importy/ }).click();
  await expect(
    page.getByRole("radio", { name: "Chyby", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByLabel("Jen poslední pokus každého roku"),
  ).toBeChecked();
  await page.getByRole("button", { name: "Průběh importu #100" }).click();
  await expect(page.getByRole("dialog").locator("pre")).toContainText(
    "<script>",
  );
  expect(await page.evaluate(() => "fixtureExecuted" in window)).toBe(false);
  await page.getByRole("button", { name: "Zavřít", exact: true }).click();
  await page.getByLabel("Jen poslední pokus každého roku").uncheck();
  await page.getByRole("radio", { name: "Všechny", exact: true }).click();
  await expect(page.getByText("1–25 z 32 · celkem 32")).toBeVisible();
  await page.getByRole("button", { name: "Další stránka" }).click();
  await expect(page.getByText("26–32 z 32 · celkem 32")).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Hledat podle profilu" })
    .fill("vzdalen");
  await expect(page.getByText("1–1 z 1 · celkem 1")).toBeVisible();
  await expect(
    page
      .getByRole("table")
      .getByRole("link", { name: "Vzdálená obec", exact: true }),
  ).toBeVisible();
  expect(
    calls.some((c) => c.includes("q=vzdalen") && c.includes("page=0")),
  ).toBe(true);
  expect(
    calls.some((c) => c.includes("status=error") && c.includes("latest=true")),
  ).toBe(true);
});
test("navigace správce podle hlavních profilů a zákaz globálních dat", async ({
  page,
  state,
}) => {
  const calls = await mockMonitoring(page);
  await page.goto("/react/admin/profily");
  await page.route("**/api/account/login", (route) =>
    route.fulfill({
      contentType: "text/plain",
      body: token("profile-admin", [1, 2]),
    }),
  );
  const count = calls.length;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Odhlásit", exact: true }).click();
  await page.getByLabel("Login", { exact: true }).fill("spravce");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  await expect(page).toHaveURL(/\/profily\/1\/prehled$/);
  const sidebar = page.locator(".sidebar nav");
  await expect(sidebar.getByRole("link")).toHaveText(["Testovací město"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "Navigace administrace" });
  await expect(menu.getByText("Moje profily", { exact: true })).toBeVisible();
  await expect(menu.getByRole("navigation").getByRole("link")).toHaveText([
    "Testovací město",
  ]);
  await page.goto("/react/admin/importy");
  await expect(
    page.getByText(
      "Tato stránka je dostupná pouze globálnímu administrátorovi.",
    ),
  ).toBeVisible();
  const extraProfiles = Array.from({ length: 8 }, (_, i) => ({
    ...state.profiles[0],
    id: 100 + i,
    name: i === 0 ? "Žluté město" : `Další obec ${i}`,
    parent: i === 0 ? null : 1,
  }));
  state.profiles.push(...extraProfiles);
  await page.evaluate(
    (value) => localStorage.setItem("id_token", value),
    token("profile-admin", [1, ...extraProfiles.map((p) => p.id)]),
  );
  state.years = [{ year, hidden: false, status: "error", validity: null }];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/react/");
  await expect(page).toHaveURL((url) =>
    url.pathname.endsWith("/admin/prehled"),
  );
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(menu.getByRole("navigation").getByRole("link")).toHaveText([
    "Přehled",
    "Testovací město",
    "Žluté město",
  ]);
  await menu.getByRole("link", { name: "Žluté město", exact: true }).click();
  await expect(page).toHaveURL(/\/profily\/100\/prehled$/);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await menu.getByRole("link", { name: "Přehled", exact: true }).click();
  await expect(
    page.getByText("Hlavní profily: 2 · podprofily: 7", { exact: true }),
  ).toBeVisible();
  const items = page.locator(".overview-attention-item");
  await expect(items).toHaveCount(8);
  await page
    .getByRole("button", { name: "Zobrazit všechny podněty (18)", exact: true })
    .click();
  await expect(items).toHaveCount(18);
  await page
    .getByRole("button", { name: "Zobrazit méně", exact: true })
    .click();
  await expect(items).toHaveCount(8);
  expect(errors).toEqual([]);
  expect(calls).toHaveLength(count);

  await page.evaluate(
    (value) => localStorage.setItem("id_token", value),
    token("profile-admin", [2]),
  );
  await page.goto("/react/admin");
  await expect(page).toHaveURL(/\/profily\/?$/);
  await page
    .getByRole("main")
    .getByRole("link", { name: "Školka", exact: true })
    .click();
  await expect(page).toHaveURL(/\/profily\/2\/prehled$/);
});
