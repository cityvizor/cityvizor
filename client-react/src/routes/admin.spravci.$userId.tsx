import { createFileRoute } from "@tanstack/react-router";
import { UsersGuard } from "@/features/users/users";
export const Route = createFileRoute("/admin/spravci/$userId")({
  component: Page,
});
function Page() {
  const { userId } = Route.useParams();
  return <UsersGuard id={/^[1-9]\d*$/.test(userId) ? Number(userId) : NaN} />;
}
