import { test, expect } from "./fixtures";

test("přiřazení se načtou i ze staršího API, chyba jednoho účtu jde obnovit", async ({
  page,
}) => {
  const assignedProfiles = [
    { id: 1, name: "Testovací město" },
    { id: 2, name: "Školka" },
  ];
  const rows = [
    ...Array.from({ length: 8 }, (_, index) => ({
      id: 100 + index,
      login: `spravce-${index}`,
      name: `Správce ${index}`,
      role: "profile-admin",
    })),
    { id: 200, login: "admin", name: "Admin", role: "admin" },
    { id: 201, login: "bez-role", name: "Bez role", role: null },
  ];
  let fail = true,
    bulk = false,
    active = 0,
    maxActive = 0;
  const details: number[] = [];
  await page.route("**/api/admin/users", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        rows.map((row) =>
          bulk
            ? {
                ...row,
                managedProfiles: row.id === 100 ? assignedProfiles : [],
              }
            : row,
        ),
      ),
    }),
  );
  await page.route(/\/api\/admin\/users\/\d+$/, async (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/").pop());
    details.push(id);
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active--;
    if (id === 101 && fail)
      return route.fulfill({ status: 500, body: "Dočasná chyba" });
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ...rows.find((row) => row.id === id),
        managedProfiles: id === 100 ? assignedProfiles : [],
      }),
    });
  });
  await page.goto("/react/admin/spravci");
  const table = page.getByRole("table");
  await expect(
    table.getByRole("link", { name: "Testovací město", exact: true }),
  ).toBeVisible();
  await expect(
    table.getByText("Přiřazení se nepodařilo načíst. Načtěte stránku znovu."),
  ).toBeVisible();
  expect(maxActive).toBeLessThanOrEqual(4);
  expect(details.slice().sort((a, b) => a - b)).toEqual(
    Array.from({ length: 8 }, (_, i) => 100 + i),
  );
  fail = false;
  await page.reload();
  await expect(
    page.getByText("Přiřazení se nepodařilo načíst. Načtěte stránku znovu."),
  ).toHaveCount(0);
  await expect(table.getByText("Žádný přiřazený profil")).toHaveCount(7);
  const count = details.length;
  bulk = true;
  await page.reload();
  await expect(
    table.getByRole("link", { name: "Testovací město", exact: true }),
  ).toBeVisible();
  expect(details).toHaveLength(count);
});
