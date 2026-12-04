import { test, expect, token } from "./fixtures";
test("správci konkrétního profilu pro admina i správce bez globálního seznamu", async ({
  page,
  state,
}) => {
  await page.goto("/react/admin/profily/1/spravci");
  await expect(
    page
      .getByRole("table")
      .getByRole("link", { name: state.account.name, exact: true }),
  ).toHaveAttribute("href", "/react/admin/spravci/11");
  await page.addInitScript(
    (value) => localStorage.setItem("id_token", value),
    token("profile-admin", [1]),
  );
  await page.goto("/react/admin/profily/1/spravci");
  const table = page.getByRole("table");
  await expect(
    table.getByText(state.account.name, { exact: true }),
  ).toBeVisible();
  await expect(table.getByRole("link")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Správa účtů", exact: true }),
  ).toHaveCount(0);
  await page.goto("/react/admin/profily/2/spravci");
  await expect(page).toHaveURL(/\/profily\?denied=true/);
  expect(
    state.calls.some((c) => c.path === "/api/admin/profiles/2/managers"),
  ).toBe(false);
  expect(state.calls.some((c) => c.path.startsWith("/api/admin/users"))).toBe(
    false,
  );
});
