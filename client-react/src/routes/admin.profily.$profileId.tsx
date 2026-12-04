import { createFileRoute } from "@tanstack/react-router";
import { ProfileShell } from "@/features/profiles/profile-shell";
export const Route = createFileRoute("/admin/profily/$profileId")({
  component: Page,
});
function Page() {
  const { profileId } = Route.useParams();
  return (
    <ProfileShell id={/^[1-9]\d*$/.test(profileId) ? Number(profileId) : NaN} />
  );
}
