import { createFileRoute, Navigate } from "@tanstack/react-router";
export const Route = createFileRoute("/admin/profily/$profileId/")({
  component: Page,
});
function Page() {
  return (
    <Navigate
      to="/admin/profily/$profileId/prehled"
      params={Route.useParams()}
      replace
    />
  );
}
