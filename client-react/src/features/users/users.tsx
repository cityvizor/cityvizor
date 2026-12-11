import { ActionMenu } from "@/components/ui/action-menu";
import { useId, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import type { User } from "@/api/types";
import { users } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { hasRole, useIdentity } from "@/auth/auth-store";
import { DataTable } from "@/components/ui/data-table";
import { Button, Notice, ErrorMessage } from "@/components/ui/primitives";
import { dateTime } from "@/shared/profile-links";
import { CreateUser } from "./create-user";
import { Password } from "./password";
import { DeleteUser } from "./delete-user";
import { UserDetail } from "./user-editor";
import { SelfAccount } from "./self-account";
export function UsersGuard({ id }: { id?: number }) {
  const identity = useIdentity();
  if (!hasRole("admin")) {
    if (identity && identity.id === id && hasRole("profile-admin"))
      return <SelfAccount id={identity.id} />;
    return (
      <Notice>
        Správa účtů je dostupná pouze globálnímu administrátorovi.
      </Notice>
    );
  }
  if (id !== undefined && (!Number.isSafeInteger(id) || id <= 0))
    return <Notice>Neplatné ID účtu.</Notice>;
  return id === undefined ? <UserList /> : <UserDetail key={id} id={id} />;
}

function roleName(role: User["role"]) {
  return role === "admin"
    ? "Administrátor"
    : role === "profile-admin"
      ? "Správce profilů"
      : "Bez role";
}
function UserList() {
  const query = useQuery({
    queryKey: keys.users,
    queryFn: ({ signal }) => users(signal),
  });
  const [creating, setCreating] = useState(false),
    [password, setPassword] = useState<User>(),
    [deleting, setDeleting] = useState<User>();
  const columns = useMemo<ColumnDef<User>[]>(
    () => [
      {
        id: "name",
        accessorFn: (u) => u.name || u.login,
        header: "Jméno",
        cell: ({ row }) => <AccountIdentity user={row.original} />,
      },
      { accessorKey: "login", header: "Login" },
      {
        id: "role",
        accessorFn: (user) => roleName(user.role),
        header: "Role",
        cell: ({ row }) => roleName(row.original.role),
      },
      {
        id: "managedProfiles",
        header: "Spravované profily",
        accessorFn: managedProfileNames,
        cell: ({ row }) => <ManagedProfiles user={row.original} />,
      },
      {
        id: "lastLogin",
        accessorFn: (u) => dateTime(u.lastLogin),
        sortingFn: (a, b) =>
          new Date(a.original.lastLogin || 0).getTime() -
          new Date(b.original.lastLogin || 0).getTime(),
        header: "Poslední přihlášení",
        cell: ({ row }) => dateTime(row.original.lastLogin),
      },
      {
        id: "actions",
        header: "Akce",
        enableColumnFilter: false,
        enableSorting: false,
        cell: ({ row }) => (
          <ActionMenu
            label={"Akce účtu " + row.original.login}
            actions={[
              {
                label: "Nastavit heslo",
                onClick: () => setPassword(row.original),
              },
              {
                label: "Smazat účet",
                danger: true,
                onClick: () => setDeleting(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );
  return (
    <>
      <div className="page-header section-actions">
        <h1 className="sr-only">Správci</h1>
        <Button variant="primary" onClick={() => setCreating(true)}>
          Přidat účet
        </Button>
      </div>
      <ErrorMessage error={query.error} />
      {query.isPending ? (
        <p>Načítám účty…</p>
      ) : query.error && !query.data ? null : (
        <DataTable
          data={query.data || []}
          getId={(u) => String(u.id)}
          searchLabel="Hledat účty"
          searchText={(u) =>
            [u.name, u.login, u.email, managedProfileNames(u)].join(" ")
          }
          quickFilters={[
            {
              label: "Role účtu",
              options: {
                admin: "Administrátor",
                "profile-admin": "Správce profilů",
                none: "Bez role",
              },
              value: (u) => u.role || "none",
            },
          ]}
          renderMobile={(u) => (
            <>
              <div className="record-heading">
                <AccountIdentity user={u} />
                <ActionMenu
                  label={"Akce účtu " + u.login}
                  actions={[
                    { label: "Nastavit heslo", onClick: () => setPassword(u) },
                    {
                      label: "Smazat účet",
                      danger: true,
                      onClick: () => setDeleting(u),
                    },
                  ]}
                />
              </div>
              <p>
                {u.login} · {roleName(u.role)}
              </p>
              <div className="account-managed-mobile">
                <small className="muted">Spravované profily</small>
                <ManagedProfiles user={u} />
              </div>
              <small>Poslední přihlášení: {dateTime(u.lastLogin)}</small>
            </>
          )}

          columns={columns}
        />
      )}
      {creating && <CreateUser onClose={() => setCreating(false)} />}{" "}
      {password && (
        <Password user={password} onClose={() => setPassword(undefined)} />
      )}{" "}
      {deleting && (
        <DeleteUser user={deleting} onClose={() => setDeleting(undefined)} />
      )}
    </>
  );
}

function AccountIdentity({ user }: { user: User }) {
  return (
    <div className="account-identity">
      <Link to="/admin/spravci/$userId" params={{ userId: String(user.id) }}>
        {user.name || user.login}
      </Link>
      <small className="muted">{user.email || "Bez e-mailu"}</small>
    </div>
  );
}

function managedProfileNames(user: User): string {
  if (user.role === "admin") return "Všechny profily";
  if (user.role !== "profile-admin") return "";
  return user.managedProfiles?.map((profile) => profile.name).join(", ") ?? "";
}
function ManagedProfiles({ user }: { user: User }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  if (user.role === "admin")
    return <span className="badge">Všechny profily</span>;
  if (user.role !== "profile-admin")
    return (
      <span className="muted" aria-label="Bez správcovství">
        —
      </span>
    );
  if (!user.managedProfiles)
    return (
      <span className="field-error" title={user.managedProfilesError}>
        Přiřazení se nepodařilo načíst. Načtěte stránku znovu.
      </span>
    );
  if (!user.managedProfiles.length)
    return <span className="muted">Žádný přiřazený profil</span>;
  return (
    <div className="account-managed-profiles">
      <div id={listId} className="account-managed-links">
        {(expanded
          ? user.managedProfiles
          : user.managedProfiles.slice(0, 2)
        ).map((profile) => (
          <Link
            key={profile.id}
            to="/admin/profily/$profileId/prehled"
            params={{ profileId: String(profile.id) }}
          >
            {profile.name}
          </Link>
        ))}
      </div>
      {user.managedProfiles.length > 2 && (
        <button
          type="button"
          className="account-managed-toggle"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? "Sbalit seznam"
            : `Zobrazit další (${user.managedProfiles.length - 2})`}
        </button>
      )}
    </div>
  );
}
