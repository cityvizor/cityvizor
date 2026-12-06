import { createFileRoute } from "@tanstack/react-router";
import { ProfileManagers } from "@/features/profiles/profile-managers";
export const Route = createFileRoute("/admin/profily/$profileId/spravci")({
  component: ProfileManagers,
});
