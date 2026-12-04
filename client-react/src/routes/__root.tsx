import { createRootRoute, Outlet, Link } from "@tanstack/react-router";
export const Route = createRootRoute({
  component: Outlet,
  notFoundComponent: () => (
    <main className="login">
      <h1>Stránka nenalezena</h1>
      <Link to="/admin/profily">Zpět na profily</Link>
    </main>
  ),
  errorComponent: ({ error }) => (
    <main className="login">
      <h1>Stránku se nepodařilo otevřít</h1>
      <p role="alert">
        {error instanceof Error ? error.message : "Neznámá chyba"}
      </p>
      <a href="/react/">Zpět na začátek</a>
    </main>
  ),
});
