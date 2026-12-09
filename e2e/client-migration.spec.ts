import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const profiles = [
  { id: 45, name: "Beta", type: "municipality", parent: null },
  { id: 46, name: "Alfa", type: "pbo", parent: 45 },
  { id: 47, name: "Gama", type: "external", parent: 45 },
];
const users = [
  { id: 1, name: "Beta", role: "admin" },
  { id: 2, name: "Alfa", role: "profile-admin" },
];

function jwt(login = "test", role = "admin") {
  const claims = {
    id: 1,
    login,
    roles: [role],
    managedProfiles: [45],
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.test`;
}

test.beforeEach(async ({ page }) => {
  let loginAttempt = 0;
  const data = {
    "/api/admin/users": users,
    "/api/admin/profiles": profiles,
    "/api/public/profiles": profiles,
    "/api/admin/profiles/45": profiles[0],
  };
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/account/login/renew")
      return route.fulfill({
        body: route.request().headers().authorization.slice("Bearer ".length),
      });
    return path === "/api/account/login"
      ? route.fulfill({ status: ++loginAttempt === 1 ? 401 : 500, body: "" })
      : route.fulfill({ json: data[path] ?? [] });
  });
});

test("login errors and timed toasts update without another click", async ({
  page,
}) => {
  await page.goto("/login");
  await page.locator('[name="username"]').fill("test");
  await page.locator('[name="password"]').fill("wrong");
  await page.locator('input[type="submit"]').click();
  await expect(
    page.getByText("Chybná emailová adresa nebo heslo."),
  ).toBeVisible();
  await page.locator('input[type="submit"]').click();
  const toast = page.getByText(
    "Neznámá chyba při přihlášení, prosím kontaktujte správce.",
  );
  await expect(toast).toBeVisible();
  await expect(toast).toHaveCount(0);
});

test("token renewal redraws login and role", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(
    token => localStorage.setItem("id_token", token),
    jwt("puvodni"),
  );
  await page.goto("/admin/profily");
  await expect(page.locator("footer")).toContainText("puvodni");
  const usersLink = page.locator('a[href="/admin/spravci"]');
  await expect(usersLink).toBeVisible();
  await page.route("**/api/account/login/renew", route =>
    route.fulfill({ body: jwt("obnoveny", "profile-admin") }),
  );
  await page.clock.fastForward(30 * 60 * 1000);
  await expect(page.locator("footer")).toContainText("obnoveny");
  await expect(usersLink).toHaveCount(0);
});

test("rejected renewal opens the login form", async ({ page }) => {
  let reject = true;
  await page.clock.install();
  await page.addInitScript(token => localStorage.setItem("id_token", token), jwt());
  await page.route("**/api/account/login/renew", route =>
    reject ? route.fulfill({ status: 401 }) : route.fallback(),
  );
  for (const path of ["/admin/profily", "/login"]) {
    await page.goto(path);
    await expect(page.locator('[name="username"]')).toBeVisible();
  }
  reject = false;
  await page.goto("/admin/profily");
  await expect(page.locator("admin-profile-list")).toBeVisible();
  reject = true;
  await page.clock.fastForward(30 * 60 * 1000);
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem("id_token"))).toBeNull();
});

test("self-demotion saves role and profiles in one PATCH", async ({ page }) => {
  const writes: unknown[] = [];
  let saved = false;
  await page.addInitScript(
    token => localStorage.setItem("id_token", token),
    jwt(),
  );
  await page.route("**/api/account/login/renew", route =>
    route.fulfill({
      body: jwt("test", saved ? "profile-admin" : "admin"),
    }),
  );
  await page.route(/\/api\/admin\/users\/1(?:\/profiles)?$/, route => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({
        json: request.url().endsWith("/profiles")
          ? []
          : { id: 1, login: "test", role: "admin" },
      });
    }
    writes.push({ method: request.method(), body: request.postDataJSON() });
    if (request.method() !== "PATCH") return route.fulfill({ status: 401 });
    saved = true;
    return route.fulfill({ status: 204 });
  });
  await page.goto("/admin/spravci/1");
  await page.locator('input[value="profile-admin"]').check();
  await page.getByRole("button", { name: /Spravované profily/ }).click();
  await page
    .getByRole("row", { name: /Beta/ })
    .getByRole("button", { name: "Přidat", exact: true })
    .click();
  await page.getByRole("button", { name: "Zavřít", exact: true }).click();
  expect(writes).toHaveLength(0);
  await page.locator("admin-user form button[type=submit]").click();
  await expect(page).toHaveURL(/\/admin\/profily$/);
  expect(writes).toEqual([
    {
      method: "PATCH",
      body: expect.objectContaining({
        role: "profile-admin",
        managedProfiles: [45],
      }),
    },
  ]);
});

async function openOwnUserAction(page: Page, action: string) {
  await page.addInitScript(token => localStorage.setItem("id_token", token), jwt());
  await page.goto("/admin/spravci");
  await page.getByRole("row", { name: /Beta/ }).getByRole("button", { name: "Akce" }).click();
  await page.getByRole("menuitem").getByText(action, { exact: true }).click();
}

test("changing your own password returns to login without reloading accounts", async ({
  page,
}) => {
  const password = randomUUID();
  let listRequests = 0;
  let attempts = 0;
  await page.route("**/api/admin/users", route => {
    listRequests++;
    return route.fallback();
  });
  await page.route("**/api/admin/users/1", route => {
    expect(route.request().postDataJSON()).toEqual({ password });
    return route.fulfill({ status: ++attempts === 1 ? 400 : 204 });
  });
  await openOwnUserAction(page, "Nastavit heslo");
  const fields = page.locator('user-set-password-modal input[type="password"]');
  const submit = page.getByRole("button", { name: "Nastavit", exact: true });
  await fields.nth(0).fill(password);
  await fields.nth(1).fill(password);
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("Server heslo odmítl.");
  await submit.click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('[name="username"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("id_token"))).toBeNull();
  expect(listRequests).toBe(1);
});

test("deleting your own account returns to login without reloading accounts", async ({
  page,
}) => {
  let listRequests = 0;
  await page.route("**/api/admin/users/1", route => {
    expect(route.request().method()).toBe("DELETE");
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/admin/users", route => {
    listRequests++;
    return route.fallback();
  });
  await openOwnUserAction(page, "Smazat");
  await page
    .locator("modal-container")
    .getByRole("button", { name: "Smazat", exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem("id_token"))).toBeNull();
  expect(listRequests).toBe(1);
});

test("foreign profile URLs show a warning and return to the profile list", async ({
  page,
}) => {
  await page.addInitScript(
    (token) => localStorage.setItem("id_token", token),
    jwt("test", "profile-admin"),
  );
  const requests: string[] = [];
  page.on("request", (request) =>
    requests.push(new URL(request.url()).pathname),
  );
  await page.goto("/admin/profily/5/data");
  await expect(page).toHaveURL(/\/admin\/profily$/);
  await expect(
    page.getByText("K tomuto profilu nemáte přístup."),
  ).toBeVisible();
  await page.locator("admin-profile-list a", { hasText: "Beta" }).click();
  await expect(page).toHaveURL(/\/admin\/profily\/45\/data$/);
  await expect(page.locator("admin-profile h2")).toHaveText("Beta");
  await page.evaluate(() => {
    history.pushState(null, "", "/admin/profily/5/data");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page).toHaveURL(/\/admin\/profily$/);
  await expect(
    page.getByText("K tomuto profilu nemáte přístup."),
  ).toBeVisible();
  expect(
    requests.some((path) => /^\/api\/admin\/profiles\/5(?:\/|$)/.test(path)),
  ).toBe(false);
});

test("event detail survives a failed history request", async ({ page }) => {
  const amounts = {
    expenditureAmount: 100,
    budgetExpenditureAmount: 200,
    incomeAmount: 0,
    budgetIncomeAmount: 0,
  };
  let releaseEvent!: () => void;
  let releaseHistory!: () => void;
  const eventReady = new Promise<void>(resolve => (releaseEvent = resolve));
  const historyReady = new Promise<void>(resolve => (releaseHistory = resolve));
  await page.route("**/api/public/profiles/e2e-obec", route =>
    route.fulfill({
      json: {
        ...profiles[0],
        url: "e2e-obec",
        status: "visible",
        sumMode: "complete",
      },
    }),
  );
  await page.route("**/api/public/profiles/45/years", route =>
    route.fulfill({ json: [{ year: 2025, ...amounts }] }),
  );
  await page.route("**/api/public/profiles/45/events/2025/1", async route => {
    await eventReady;
    await route.fulfill({
      json: {
        id: 1,
        name: "Testovací akce",
        ...amounts,
      },
    });
  });
  await page.route(
    "**/api/public/profiles/45/events/history/1",
    async route => {
      await historyReady;
      await route.fulfill({ status: 500, body: "" });
    },
  );
  const codelistsLoaded = page.waitForResponse(response =>
    response.url().includes("/codelists/paragraphs"),
  );
  await page.goto("/e2e-obec/hospodareni/vydaje;rok=2025;akce=1");
  await codelistsLoaded;
  await page.evaluate(
    () =>
      new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  releaseEvent();
  const heading = page.locator("event-detail-modal h2");
  try {
    await expect(heading).toHaveText("Testovací akce (2025)");
  } finally {
    releaseHistory();
  }
  await expect(
    page.getByText("Nepodařilo se načíst historii akce."),
  ).toBeVisible();
  await expect(heading).toBeVisible();
});

for (const [path, name, field, count, descending] of [
  ["/admin/spravci", "Správci", "Jméno", 2, "Beta"],
  ["/admin/profily", "Profily", "Název", 3, "Gama"],
  ["/admin/profily/45/podprofily", "Podprofily", "Název", 2, "Gama"],
] as const) {
  test(`${name}: asynchronous rows, sorting and filters`, async ({ page }) => {
    await page.addInitScript(
      token => localStorage.setItem("id_token", token),
      jwt(),
    );
    await page.goto(path);
    const table = page.getByRole("table", { name, exact: true });
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(count);
    await page
      .getByRole("button", { name: `Seřadit podle: ${field}`, exact: true })
      .click();
    await expect(rows.first()).toContainText(descending);
    await page
      .getByRole("textbox", { name: `Filtrovat: ${field}`, exact: true })
      .fill("Alfa");
    await expect(rows).toHaveCount(1);
  });
}
