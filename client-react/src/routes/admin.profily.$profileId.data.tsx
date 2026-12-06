import { createFileRoute } from "@tanstack/react-router";
import { Years } from "@/features/years/years";
export const Route = createFileRoute("/admin/profily/$profileId/data")({
  component: Years,
});
