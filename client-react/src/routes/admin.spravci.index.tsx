import { createFileRoute } from "@tanstack/react-router";
import { UsersGuard } from "@/features/users/users";
export const Route = createFileRoute("/admin/spravci/")({
  component: UsersGuard,
});
