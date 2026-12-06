import { createFileRoute } from "@tanstack/react-router";
import { ProfileOverview } from "@/features/profiles/profile-overview";
export const Route = createFileRoute("/admin/profily/$profileId/prehled")({
  component: ProfileOverview,
});
