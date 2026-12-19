import { test as base, expect, type Page } from "@playwright/test";
export const profile = {
  id: 1,
  name: "Testovací město",
  url: "testovaci-mesto",
  type: "municipality",
  status: "hidden",
  parent: null,
  sectionId: 1,
  sumMode: "complete",
  excludeInternalTransfers: true,
};
export const profiles = [
  profile,
  {
    ...profile,
    id: 2,
    name: "Školka",
    type: "pbo",
    parent: 1,
    pboCategoryId: "school",
  },
  { ...profile, id: 3, name: "Prázdný", type: "empty", parent: 1 },
  {
    ...profile,
    id: 4,
    name: "Externí",
    type: "external",
    url: "https://example.org",
  },
];
export const account = {
  id: 11,
  login: "test-admin",
  name: "Testovací správce",
  email: "",
  role: "profile-admin",
};
export function session(role = "admin", managedProfiles = [1], id = 99) {
  return {
    id,
    login: "fixture-" + role,
    roles: ["user", role],
    managedProfiles,
    csrfToken: "csrf-" + id,
    sessionMarker: "session-" + id,
  };
}
export interface State {
  session: ReturnType<typeof session> | null;
  profiles: typeof profiles;
  years: Record<string, unknown>[];
  account: typeof account;
  assignments: number[];
  calls: { path: string; method: string; body: unknown }[];
}
export const test = base.extend<{ state: State }>({
  state: [
    async ({ context }, use) => {
      const state: State = {
        session: session(),
        profiles: structuredClone(profiles),
        years: [
          {
            year: 2025,
            hidden: true,
            validity: "2025-12-31",
            importUrl: "https://example.org/source.zip",
            importFormat: "cityvizor",
            importPeriodMinutes: "60",
          },
        ],
        account: { ...account },
        assignments: [1],
        calls: [],
      };
      await context.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          path = url.pathname,
          method = req.method();
        let body: unknown;
        try {
          body = req.postDataJSON();
        } catch {
          body = req.postData();
        }
        state.calls.push({ path, method, body });
        const reply = (value: unknown, status = 200) =>
          route.fulfill({
            status,
            contentType: "application/json",
            body: JSON.stringify(value),
          });
        if (path === "/api/account/me")
          return reply(state.session, state.session ? 200 : 401);
        if (path === "/api/auth/sign-in/email") {
          state.session = session();
          return reply({});
        }
        if (path === "/api/auth/sign-out") {
          if (
            !state.session ||
            req.headers()["x-csrf-token"] !== state.session.csrfToken
          )
            return reply({}, 403);
          state.session = null;
          return reply({});
        }
        if (path === "/api/admin/account") {
          if (
            state.session?.id !== state.account.id ||
            req.headers()["x-csrf-token"] !== state.session.csrfToken
          )
            return reply({}, 403);
          if (method === "PATCH") Object.assign(state.account, body);
          if (method === "DELETE") {
            if (
              (body as { currentPassword: string }).currentPassword !==
              "fixture-only"
            )
              return reply({}, 422);
            state.session = null;
            return route.fulfill({ status: 204 });
          }
          return reply(state.account);
        }
        if (path === "/api/auth/change-password") {
          if (
            !state.session ||
            req.headers()["x-csrf-token"] !== state.session.csrfToken
          )
            return reply({}, 403);
          state.session = null;
          return reply({});
        }
        if (path === "/api/public/features/auth")
          return reply({ reactAdmin: true, authReady: true });
        if (path === "/api/public/features")
          return reply({
            "react-admin": true,
            "exclude-internal-transfers": true,
          });
        if (path === "/api/admin/pbo-categories")
          return reply([
            { pboCategoryId: "school", pboCategoryCsName: "Školství" },
          ]);
        if (path === "/api/admin/sections")
          return reply([{ sectionId: 1, csName: "Obce" }]);
        if (path === "/api/public/profiles") return reply(state.profiles);
        if (path === "/api/admin/profiles") return reply(state.profiles);
        if (path === "/api/admin/users")
          return reply([
            {
              ...state.account,
              managedProfiles:
                state.account.role === "profile-admin"
                  ? state.profiles
                      .filter((p) => state.assignments.includes(p.id))
                      .map((p) => ({ id: p.id, name: p.name }))
                  : [],
            },
          ]);
        if (path.includes("/check-login/")) return reply(false);
        if (path === "/api/admin/users/11/invitation") return reply(null);
        if (path === "/api/admin/users/11/profiles") {
          if (method === "PUT") state.assignments = body as number[];
          return method === "GET"
            ? reply(state.assignments)
            : route.fulfill({ status: 204 });
        }
        if (path === "/api/admin/users/11") {
          if (method === "PATCH") {
            const { managedProfiles, ...account } = body as {
              managedProfiles?: number[];
            };
            if (managedProfiles) state.assignments = managedProfiles;
            Object.assign(state.account, account);
          }
          return method === "GET"
            ? reply({
                ...state.account,
                managedProfiles: state.assignments.map((id) => ({
                  id,
                  name: "Profil",
                })),
              })
            : route.fulfill({ status: 204 });
        }
        const yearsMatch = path.match(
          /^\/api\/admin\/profiles\/(\d+)\/years(?:\/(\d+))?$/,
        );
        if (yearsMatch) {
          const year = Number(yearsMatch[2]);
          if (method === "PUT") state.years.push({ year, ...(body as object) });
          if (method === "PATCH")
            Object.assign(state.years.find((y) => y.year === year) || {}, body);
          if (method === "DELETE")
            state.years = state.years.filter((y) => y.year !== year);
          return method === "GET"
            ? reply(state.years)
            : route.fulfill({ status: method === "PUT" ? 201 : 204 });
        }
        if (/^\/api\/admin\/profiles\/\d+\/subprofiles-summary$/.test(path)) {
          const parent = Number(path.split("/")[4]);
          const children = state.profiles.filter((p) => p.parent === parent);
          const budgetCount = children.filter((p) =>
            ["municipality", "pbo"].includes(p.type),
          ).length;
          return reply({
            year: new Date().getFullYear(),
            total: children.length,
            budgetCount,
            withData: 0,
            missingData: budgetCount,
          });
        }
        const managersMatch = path.match(
          /^\/api\/admin\/profiles\/(\d+)\/managers$/,
        );
        if (managersMatch) {
          const profileId = Number(managersMatch[1]);
          if (!state.profiles.some((p) => p.id === profileId))
            return reply({}, 404);
          return reply([
            ...(state.account.role === "profile-admin" &&
            state.assignments.includes(profileId)
              ? [state.account]
              : []),
          ]);
        }
        if (path.endsWith("/imports"))
          return reply([
            {
              id: 8,
              year: 2025,
              status: "success",
              created: "2025-12-31T12:00:00Z",
              warningCount: 2,
              logs: "<script>fixture</script>\nZpracováno.",
            },
          ]);
        if (path.endsWith("/import-token"))
          return method === "DELETE"
            ? route.fulfill({ status: 204 })
            : route.fulfill({
                contentType: "text/plain",
                body: "synthetic-service-token",
              });
        if (path.endsWith("/avatar")) return route.fulfill({ status: 204 });
        const match = path.match(/^\/api\/admin\/profiles\/(\d+)$/);
        if (match) {
          const p = state.profiles.find((p) => p.id === Number(match[1]));
          if (!p) return reply({}, 404);
          if (method === "PATCH") Object.assign(p, body);
          if (method === "DELETE")
            state.profiles = state.profiles.filter((x) => x.id !== p.id);
          return method === "GET" ? reply(p) : route.fulfill({ status: 204 });
        }
        if (path.startsWith("/api/import/")) return reply({ id: 101 }, 201);
        return reply({ error: "Unexpected fixture endpoint " + path }, 404);
      });
      await use(state);
    },
    { auto: true },
  ],
});
export { expect };
export async function openProfile(page: Page, tab = "data", id = 1) {
  await page.goto("/react/admin/profily/" + id + "/" + tab);
}
export const csv = {
  name: "fixture.CSV",
  mimeType: "text/csv",
  buffer: Buffer.from("test;data\n"),
};
export const kxx = {
  name: "fixture.KXX",
  mimeType: "text/plain",
  buffer: Buffer.from("fixture"),
};
