import { test, expect, session, openProfile, csv, kxx } from "./fixtures";
import type { Page } from "@playwright/test";

// Malá sada klíčových průchodů. API je v každém testu nahrazené fixtures;
// nekontrolujeme pixelové rozměry ani každou kombinaci polí a breakpointů.

test("odhlášení z Better Auth skryje data v druhé kartě i při výpadku ověření", async ({
  page,
  context,
}) => {
  await page.goto("/react/admin");
  const other = await context.newPage();
  await other.goto("/react/admin/spravci/11");
  const draft = other.getByLabel("Jméno", { exact: true });
  await draft.fill("Rozpracovaný účet");
  const refreshed = other.waitForResponse("**/api/account/me");
  await page.evaluate(() =>
    localStorage.setItem("cityvizor-auth-change", "fixture-change"),
  );
  await refreshed;
  await expect(draft).toHaveValue("Rozpracovaný účet");
  await other.route("**/api/account/me", (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.getByRole("button", { name: "Odhlásit" }).click();
  await expect(
    other.getByRole("heading", { name: "Přihlášení do administrace" }),
  ).toBeVisible();
});

test("přihlášení, mobilní seznam a odhlášení", async ({ page, state }) => {
  state.profiles = Array.from({ length: 35 }, (_, index) => ({
    ...state.profiles[0],
    id: index + 1,
    name: `Obec ${String(index + 1).padStart(2, "0")}`,
    url: `obec-${index + 1}`,
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  state.session = null;
  await page.goto("/react/login");
  await page
    .getByLabel("Uživatelské jméno nebo e-mail", { exact: true })
    .fill("spravce");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await expect(page.getByText("1–25 z 35 · celkem 35")).toBeVisible();
  expect(
    state.calls.find((c) => c.path === "/api/auth/sign-in/email")?.body,
  ).toEqual({
    email: "spravce",
    password: "fixture-only",
  });
  const search = page.getByRole("searchbox", { name: "Hledat profily" });
  await search.fill("Obec 35");
  await expect(
    page.getByRole("link", { name: "Obec 35", exact: true }),
  ).toBeVisible();
  await search.fill("");
  await page
    .getByRole("button", { name: "Další stránka", exact: true })
    .click();
  await expect(page.getByText("26–35 z 35 · celkem 35")).toBeVisible();
  await page
    .getByRole("combobox", { name: "Řadit podle", exact: true })
    .selectOption("name");
  await page.getByRole("button", { name: "Směr řazení", exact: true }).click();
  await expect(
    page.locator(".mobile-records .record-card").first(),
  ).toContainText("Obec 35");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Odhlásit", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Přihlášení do administrace" }),
  ).toBeVisible();
});

test("změna identity vyčistí detail a oprávnění blokují cizí URL", async ({
  page,
  state,
}) => {
  await openProfile(page);
  await expect(
    page.getByRole("heading", { name: "Testovací město" }),
  ).toBeVisible();
  state.profiles = [];
  state.session = session("profile-admin", [], 22);
  await page.evaluate(() =>
    window.dispatchEvent(
      new StorageEvent("storage", { key: "cityvizor-auth-change" }),
    ),
  );
  await expect(page.getByText("Nemáte dostupné profily.")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Testovací město" }),
  ).toHaveCount(0);
  await openProfile(page, "data", 2);
  await expect(
    page.getByText("K tomuto profilu nemáte přístup."),
  ).toBeVisible();
  expect(state.calls.some((c) => c.path.includes("/profiles/2"))).toBeFalsy();
  await page.goto("/react/admin/prehled");
  await expect(page).toHaveURL(/\/profily\/?$/);
  await expect(page.getByText("Nemáte dostupné profily.")).toBeVisible();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("link", { name: "Přehled", exact: true }),
  ).toHaveCount(0);
  await page.goto("/react/admin/spravci");
  await expect(
    page.getByText(
      "Správa účtů je dostupná pouze globálnímu administrátorovi.",
    ),
  ).toBeVisible();
  expect(state.calls.some((c) => c.path.includes("/users"))).toBeFalsy();
});

test("nastavení zachová draft při uploadu i souběžném ukládání", async ({
  page,
  state,
}) => {
  await page.route("**/api/public/features", (route) =>
    route.fulfill({
      json: { "react-admin": true, "exclude-internal-transfers": false },
    }),
  );
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let submitted: Record<string, unknown> | undefined;
  await page.route("**/api/admin/profiles/1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    submitted = route.request().postDataJSON();
    await gate;
    Object.assign(state.profiles[0], submitted);
    await route.fulfill({ status: 204 });
  });
  await openProfile(page, "nastaveni");
  const name = page.getByLabel("Název", { exact: true });
  await name.fill("Odeslaný název");
  await page.getByLabel("Soubor znaku").setInputFiles({
    name: "znak.PNG",
    mimeType: "image/png",
    buffer: Buffer.from("fixture"),
  });
  await page.getByRole("button", { name: "Nahrát znak", exact: true }).click();
  await expect(page.getByText("znak.PNG", { exact: true })).toHaveCount(0);
  await expect(name).toHaveValue("Odeslaný název");
  await page.getByRole("button", { name: "Uložit nastavení" }).click();
  await name.fill("Novější název");
  release();
  await expect(
    page.getByText(
      /Nastavení uloženo a znovu načteno.|Odeslané změny jsou uložené./,
    ),
  ).toBeVisible();
  await expect(name).toHaveValue("Novější název");
  await expect(
    page.getByRole("button", { name: "Uložit nastavení" }),
  ).toBeEnabled();
  expect(submitted).toMatchObject({ name: "Odeslaný název" });
  expect(submitted).not.toHaveProperty("excludeInternalTransfers");
  expect(state.profiles[0].excludeInternalTransfers).toBe(true);
  await page.getByRole("button", { name: "Zahodit", exact: true }).click();
  await expect(name).toHaveValue("Odeslaný název");
});

test("profil se založí jen jednou a smazání vyžaduje ověřený výsledek", async ({
  page,
  state,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let posts = 0;
  await page.route("**/api/admin/profiles", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    posts++;
    const body = route.request().postDataJSON();
    await gate;
    state.profiles.push({ ...state.profiles[0], ...body, id: 5 });
    await route.fulfill({
      status: 201,
      headers: { Location: "/profiles/5" },
      body: "Created",
    });
  });
  await page.goto("/react/admin/profily");
  await page
    .getByRole("button", { name: "Přidat profil", exact: true })
    .click();
  await page.getByLabel("Název", { exact: true }).fill("Nový profil");
  await page.getByLabel("Adresa", { exact: true }).fill("novy-profil");
  await page.getByRole("button", { name: "Vytvořit profil" }).click();
  await expect(
    page.getByRole("button", { name: "Zahodit", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Vytvořit profil" }),
  ).toBeDisabled();
  release();
  await expect(page).toHaveURL(/profily\/5\/nastaveni$/);
  expect(posts).toBe(1);
  await page.route("**/api/admin/profiles/5", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 204 })
      : route.fallback(),
  );
  await page.goto("/react/admin/profily");
  await page.getByRole("button", { name: "Akce profilu Nový profil" }).click();
  await page.getByRole("menuitem", { name: "Smazat", exact: true }).click();
  await page.getByRole("button", { name: "Smazat", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Profil je stále přítomen",
  );
});

test("roky chrání importní zdroj a ověřují zápis i odstranění", async ({
  page,
  state,
}) => {
  await openProfile(page);
  await page.getByRole("button", { name: "Akce roku 2025" }).click();
  await page.getByRole("menuitem", { name: "Zveřejnit", exact: true }).click();
  await page.getByRole("button", { name: "Akce roku 2025" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Skrýt", exact: true }),
  ).toBeVisible();
  expect(state.calls.find((c) => c.method === "PATCH")?.body).toEqual({
    hidden: false,
  });
  expect(state.years[0].importUrl).toBe("https://example.org/source.zip");
  await page.keyboard.press("Escape");
  await page.route("**/api/admin/profiles/1/years/*", (route) =>
    route.fulfill({ status: route.request().method() === "PUT" ? 201 : 204 }),
  );
  await page.getByRole("button", { name: "Přidat rozpočtový rok" }).click();
  await page.getByLabel("Rok", { exact: true }).fill("2030");
  await page.getByRole("button", { name: "Uložit rok" }).click();
  await expect(page.getByRole("alert")).toContainText("nepodařilo ověřit");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Zrušit", exact: true }).click();
  await page.getByRole("button", { name: "Akce roku 2025" }).click();
  await page.getByRole("menuitem", { name: "Smazat rok", exact: true }).click();
  await page.getByRole("button", { name: "Smazat", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Rok je stále přítomen");
});

test("rok zamkne pole během zápisu i ověření uložených dat", async ({
  page,
  state,
}) => {
  let releaseWrite!: () => void;
  const writeGate = new Promise<void>((resolve) => (releaseWrite = resolve));
  let releaseRead!: () => void;
  const readGate = new Promise<void>((resolve) => (releaseRead = resolve));
  let submitted: Record<string, unknown> | undefined;
  let verifying = false;
  await page.route("**/api/admin/profiles/1/years/2025", async (route) => {
    submitted = route.request().postDataJSON();
    await writeGate;
    Object.assign(state.years[0], submitted);
    await route.fulfill({ status: 204 });
  });
  await openProfile(page);
  await page.getByRole("button", { name: "Akce roku 2025" }).click();
  await page
    .getByRole("menuitem", { name: "Upravit rok", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("URL přímého ZIPu")
    .fill("https://example.org/new.zip");
  await page.route("**/api/admin/profiles/1/years", async (route) => {
    verifying = true;
    await readGate;
    await route.fallback();
  });
  await dialog.getByRole("button", { name: "Uložit rok" }).click();
  const fields = dialog.locator("input, select");
  await expect(fields).toHaveCount(5);
  for (const field of await fields.all()) await expect(field).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Zrušit" })).toBeDisabled();
  releaseWrite();
  await expect.poll(() => verifying).toBe(true);
  for (const field of await fields.all()) await expect(field).toBeDisabled();
  await expect(dialog.getByLabel("URL přímého ZIPu")).toHaveValue(
    "https://example.org/new.zip",
  );
  releaseRead();
  await expect(dialog).toHaveCount(0);
  expect(submitted).toMatchObject({ importUrl: "https://example.org/new.zip" });
});

async function startUpload(page: Page, format = "csv", id = 1) {
  await openProfile(page, "data", id);
  await page.getByRole("button", { name: "Nahrát data", exact: true }).click();
  await page
    .getByRole("radio", {
      name: format === "kxx" ? "GINIS KXX" : "Cityvizor CSV",
      exact: false,
    })
    .check();
  await page.getByRole("button", { name: "Pokračovat" }).click();
}

async function dropFiles(page: Page, label: string, ...files: (typeof csv)[]) {
  const field = page.locator(".file-picker").filter({
    has: page.getByLabel(label, { exact: true }),
  });
  const dataTransfer = await page.evaluateHandle(
    (entries) => {
      const data = new DataTransfer();
      for (const { name, mimeType, bytes } of entries)
        data.items.add(
          new File([new Uint8Array(bytes)], name, { type: mimeType }),
        );
      return data;
    },
    files.map(({ buffer, ...file }) => ({
      ...file,
      bytes: Array.from(buffer),
    })),
  );
  try {
    await field.dispatchEvent("dragover", { dataTransfer });
    await expect(field).toHaveAttribute("data-dragging", "true");
    await field.dispatchEvent("drop", { dataTransfer });
    await expect(field).not.toHaveAttribute("data-dragging");
  } finally {
    await dataTransfer.dispose();
  }
}

test("změna účtu během uploadu zastaví celou CSV dávku", async ({
  page,
  state,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const uploads: string[] = [];
  await page.route("**/api/import/profiles/1/*", async (route) => {
    uploads.push(route.request().url());
    await gate;
    await route.fulfill({ status: 201, json: { id: 101 } });
  });
  await startUpload(page);
  await page.getByLabel("Faktury CSV", { exact: true }).setInputFiles(csv);
  await page
    .getByLabel("Číselník akcí CSV", { exact: true })
    .setInputFiles(csv);
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByLabel("Platnost dat").fill("2025-12-31");
  await page.getByLabel("Faktury CSV ·").selectOption("PATCH");
  await page.getByLabel("Číselník akcí CSV ·").selectOption("POST");
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByRole("button", { name: "Odeslat ke zpracování" }).click();
  await expect.poll(() => uploads.length).toBe(1);
  const cancelled = page.waitForEvent("requestfailed", {
    predicate: (request) =>
      request.url().endsWith("/api/import/profiles/1/payments"),
  });
  state.session = session("admin", [1], 22);
  await page.evaluate(() =>
    window.dispatchEvent(
      new StorageEvent("storage", { key: "cityvizor-auth-change" }),
    ),
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  release();
  await cancelled;
  expect(uploads).toHaveLength(1);
});

test("CSV opakuje jen odmítnutý soubor a výsledek je přístupný na mobilu", async ({
  page,
  state,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let eventRequests = 0;
  await page.route("**/api/import/profiles/1/events", (route) => {
    eventRequests++;
    return eventRequests === 1
      ? route.fulfill({ status: 400, body: "fixture rejection" })
      : route.fulfill({ status: 201, json: { id: 102 } });
  });
  await startUpload(page);
  const invoice = { ...csv, name: "faktury.CSV" };
  await dropFiles(page, "Faktury CSV", csv, invoice);
  await expect(page.getByRole("alert")).toHaveText(
    "Do jednoho pole vložte jen jeden soubor.",
  );
  await dropFiles(page, "Faktury CSV", kxx);
  await expect(page.getByRole("alert")).toHaveText(
    "Vyberte soubor s příponou .csv.",
  );
  await dropFiles(page, "Faktury CSV", invoice);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText(invoice.name, { exact: true })).toBeVisible();
  await dropFiles(page, "Faktury CSV", { ...csv, buffer: Buffer.alloc(0) });
  await expect(page.getByRole("alert")).toHaveText("Soubor je prázdný.");
  await expect(page.getByText(invoice.name, { exact: true })).toBeVisible();
  await page
    .getByLabel("Číselník akcí CSV", { exact: true })
    .setInputFiles(csv);
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByLabel("Platnost dat").fill("2025-12-31");
  await page.getByLabel("Faktury CSV ·").selectOption("PATCH");
  await page.getByLabel("Číselník akcí CSV ·").selectOption("POST");
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByRole("button", { name: "Odeslat ke zpracování" }).click();
  await expect(
    page.getByText("Přenos skončil.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText("Přijato ke zpracování", { exact: false }),
  ).toHaveCount(1);
  await expect(page.locator('.steps [aria-current="step"]')).toBeInViewport({
    ratio: 1,
  });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Znovu odeslat odmítnuté" }).click();
  await expect(
    page.getByText("Přijato ke zpracování", { exact: false }),
  ).toHaveCount(2);
  expect(eventRequests).toBe(2);
  const invoices = state.calls.filter(
    (c) => c.path === "/api/import/profiles/1/payments",
  );
  expect(invoices).toHaveLength(1);
  expect(invoices[0].method).toBe("PATCH");
  expect(invoices[0].body).toContain('name="payments"; filename="faktury.CSV"');
});

test("KXX validuje celý přenos před odesláním a páruje oba soubory", async ({
  page,
  state,
}) => {
  await startUpload(page, "kxx");
  await dropFiles(page, "Účetní KXX", kxx);
  await page.getByLabel("Rozpočtový KXX", { exact: true }).setInputFiles(kxx);
  await page
    .getByLabel("Číselník akcí CSV", { exact: true })
    .setInputFiles(csv);
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByLabel("Platnost dat").fill("2025-12-31");
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "vyberte podporovaný režim",
  );
  expect(
    state.calls.filter((c) => c.path.startsWith("/api/import/")),
  ).toHaveLength(0);
  await page.getByLabel("Číselník akcí CSV ·").selectOption("POST");
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByRole("button", { name: "Odeslat ke zpracování" }).click();
  await expect(
    page.getByText("Přenos skončil.", { exact: false }),
  ).toBeVisible();
  const imports = state.calls.filter((c) => c.path.startsWith("/api/import/"));
  expect(imports.map((c) => [c.path, c.method])).toEqual([
    ["/api/import/profiles/1/ginis-kxx", "POST"],
    ["/api/import/profiles/1/events", "POST"],
  ]);
  expect(imports[0].body).toContain('name="accounting"');
  expect(imports[0].body).toContain('name="budget"');
});

test("PBO používá vlastní importní endpointy a podporované režimy", async ({
  page,
  state,
}) => {
  await startUpload(page, "csv", 2);
  await dropFiles(page, "Očekávaný plán CSV", csv);
  await page
    .getByLabel("Analytické účty CSV", { exact: true })
    .setInputFiles(csv);
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByLabel("Platnost dat").fill("2025-12-31");
  await page.getByLabel("Očekávaný plán CSV ·").selectOption("PATCH");
  const analytics = page.getByLabel("Analytické účty CSV ·");
  await expect(analytics.locator('option[value="PATCH"]')).toHaveCount(0);
  await analytics.selectOption("POST");
  await page.getByRole("button", { name: "Pokračovat" }).click();
  await page.getByRole("button", { name: "Odeslat ke zpracování" }).click();
  await expect(
    page.getByText("Přenos skončil.", { exact: false }),
  ).toBeVisible();
  const imports = state.calls.filter((c) => c.path.startsWith("/api/import/"));
  expect(imports.map((c) => [c.path, c.method])).toEqual([
    ["/api/import/profiles/2/plans/expected", "PATCH"],
    ["/api/import/profiles/2/aa/names", "POST"],
  ]);
  expect(imports[0].body).toContain('name="expectedPlan"');
  expect(imports[1].body).toContain('name="aaNames"');
});

test("správce profilu upraví a smaže vlastní účet přes relaci Better Auth", async ({
  page,
  state,
}) => {
  state.session = session("profile-admin", [1], state.account.id);
  await page.goto("/react/admin/spravci/11");
  await page.getByLabel("Jméno", { exact: true }).fill("Nové jméno");
  await page.getByLabel("Kontaktní e-mail").fill("kontakt@example.test");
  await page.getByRole("button", { name: "Uložit účet" }).click();
  await expect(page.getByText("Údaje účtu uloženy.")).toBeVisible();
  expect(state.account).toMatchObject({
    name: "Nové jméno",
    email: "kontakt@example.test",
  });
  await page.getByRole("button", { name: "Smazat účet" }).click();
  const password = page.getByLabel("Současné heslo");
  await password.fill("wrong");
  await page.getByRole("button", { name: "Smazat", exact: true }).click();
  await expect(
    page.getByText("Současné heslo se nepodařilo ověřit."),
  ).toBeVisible();
  await password.fill("fixture-only");
  await page.getByRole("button", { name: "Smazat", exact: true }).click();
  await expect(page).toHaveURL(/\/react\/login$/);
});

test("změna hesla správce profilu používá Better Auth", async ({
  page,
  state,
}) => {
  state.session = session("profile-admin", [1], state.account.id);
  await page.goto("/react/admin/spravci/11");
  await page.getByRole("link", { name: "Změnit heslo" }).click();
  const change = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Změna hesla" }) });
  await change.getByLabel("Současné heslo").fill("fixture-only");
  await change.getByLabel("Nové heslo").fill("new-fixture-pass");
  await change.getByRole("button", { name: "Změnit heslo" }).click();
  await expect(page).toHaveURL(/\/react\/login$/);
  expect(
    state.calls.find((call) => call.path === "/api/auth/change-password")?.body,
  ).toEqual({
    currentPassword: "fixture-only",
    newPassword: "new-fixture-pass",
  });
});

test("smazání vlastního účtu přejde na přihlášení", async ({ page, state }) => {
  state.account.role = "admin";
  state.session = session("admin", [], state.account.id);
  await page.goto("/react/admin/spravci/11");
  await page.getByRole("button", { name: "Smazat účet" }).click();
  const listRequests = () =>
    state.calls.filter((call) => call.path === "/api/admin/users").length;
  const before = listRequests();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Smazat" })
    .click();
  await expect(page).toHaveURL(/\/react\/login$/);
  await expect(
    page.getByLabel("Uživatelské jméno nebo e-mail", { exact: true }),
  ).toBeVisible();
  expect(state.session).toBeNull();
  expect(listRequests()).toBe(before);
});

test("Přehled správce ukazuje skutečný souhrn bez dědění oprávnění", async ({
  page,
  state,
}) => {
  const year = new Date().getFullYear();
  state.session = session("profile-admin", [1]);
  state.years = [
    { year, hidden: false, status: "success" },
    { year: year - 1, hidden: false, status: "error" },
    { year: year + 4, hidden: true },
  ];
  await page.goto("/react/admin/profily");
  await page
    .getByRole("main")
    .getByRole("link", { name: "Testovací město", exact: true })
    .click();
  await expect(page).toHaveURL(/\/profily\/1\/prehled$/);
  const stat = (name: string) =>
    page
      .locator(".overview-stat")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(stat("Chybné importy").locator(".overview-value")).toHaveText(
    "1",
  );
  await expect(stat("Přímé podprofily")).toContainText(
    `Chybí data ${year}: 1 z 1`,
  );
  await page.route("**/api/admin/profiles/1/subprofiles-summary", (route) =>
    route.fulfill({
      json: { year, total: 2, budgetCount: 1, withData: 1, missingData: 0 },
    }),
  );
  await page.reload();
  await expect(stat("Přímé podprofily")).toContainText(
    `Všechny mají data ${year}`,
  );
  expect(
    state.calls.some(
      (c) =>
        /^\/api\/admin\/profiles\/[23](?:\/|$)/.test(c.path) ||
        c.path.startsWith("/api/admin/users"),
    ),
  ).toBe(false);
  await stat(`Data pro rok ${year}`).click({ position: { x: 12, y: 12 } });
  await expect(page.getByRole("dialog")).toContainText(
    `Testovací město · ${year}`,
  );
  expect(state.calls.some((c) => c.method !== "GET")).toBe(false);
  await page.getByRole("button", { name: "Zrušit", exact: true }).click();
  state.years = [{ year: year + 4, hidden: true, status: "success" }];
  await page.reload();
  await stat(`Data pro rok ${year}`).click({ position: { x: 12, y: 12 } });
  await expect(page).toHaveURL(/\/profily\/1\/data$/);
});
