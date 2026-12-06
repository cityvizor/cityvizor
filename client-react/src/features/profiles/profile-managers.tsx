import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import type { ProfileManager } from "@/api/types";
import { profileManagers } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { hasRole } from "@/auth/auth-store";
import { ErrorMessage } from "@/components/ui/primitives";
import { DataTable } from "@/components/ui/data-table";
import { useProfile } from "./profile-shell";
function ManagerIdentity({
  user,
  editable,
}: {
  user: ProfileManager;
  editable: boolean;
}) {
  return (
    <div className="account-identity">
      {editable ? (
        <Link to="/admin/spravci/$userId" params={{ userId: String(user.id) }}>
          {user.name || user.login}
        </Link>
      ) : (
        <strong>{user.name || user.login}</strong>
      )}
      <small className="muted">{user.email || "Bez e-mailu"}</small>
    </div>
  );
}
export function ProfileManagers() {
  const p = useProfile();
  const editable = hasRole("admin");
  const query = useQuery({
    queryKey: keys.profileManagers(p.id),
    queryFn: ({ signal }) => profileManagers(p.id, signal),
  });
  const columns = useMemo<ColumnDef<ProfileManager>[]>(
    () => [
      {
        id: "name",
        header: "Jméno",
        accessorFn: (user) => user.name || user.login,
        cell: ({ row }) => (
          <ManagerIdentity user={row.original} editable={editable} />
        ),
      },
      { accessorKey: "login", header: "Login" },
    ],
    [editable],
  );
  return (
    <>
      <h2 className="sr-only">Správci profilu</h2>
      {editable && (
        <div className="page-header section-actions">
          <Link className="button secondary" to="/admin/spravci">
            Správa účtů
          </Link>
        </div>
      )}
      <ErrorMessage error={query.error} />
      {query.isPending ? (
        <p role="status">Načítám správce…</p>
      ) : (
        query.data && (
          <DataTable
            data={query.data}
            columns={columns}
            getId={(user) => String(user.id)}
            empty="Tento profil nemá žádného správce."
            searchLabel="Hledat správce profilu"
            searchText={(user) => [user.name, user.login, user.email].join(" ")}
            renderMobile={(user) => (
              <>
                <ManagerIdentity user={user} editable={editable} />
                <p>{user.login}</p>
              </>
            )}
          />
        )
      )}
    </>
  );
}
