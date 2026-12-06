import { createFileRoute } from "@tanstack/react-router";
import { ProfileList } from "@/features/profiles/profile-list";
import { Notice } from "@/components/ui/primitives";
export const Route = createFileRoute("/admin/profily/")({
  validateSearch: (search: Record<string, unknown>): { denied?: boolean } => ({
    denied:
      search.denied === true || search.denied === "true" ? true : undefined,
  }),
  component: Page,
});
function Page() {
  const { denied } = Route.useSearch();
  return (
    <>
      {denied && <Notice>K tomuto profilu nemáte přístup.</Notice>}
      <ProfileList />
    </>
  );
}
