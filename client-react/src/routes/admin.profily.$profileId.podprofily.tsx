import { createFileRoute } from "@tanstack/react-router";
import { ProfileList } from "@/features/profiles/profile-list";
import { useProfile } from "@/features/profiles/profile-shell";
export const Route = createFileRoute("/admin/profily/$profileId/podprofily")({
  component: Page,
});
function Page() {
  return <ProfileList childrenOf={useProfile().id} />;
}
