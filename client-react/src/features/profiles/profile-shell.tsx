import { ExternalLink } from "lucide-react";
import { ProfileStatus } from "@/components/ui/status";
import { createContext, useContext, useRef, useEffect } from "react";
import { Link, Outlet, Navigate, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { profile } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import type { Profile } from "@/api/types";
import { canManageProfile, useIdentity } from "@/auth/auth-store";
import { ErrorMessage, Notice } from "@/components/ui/primitives";
import { typeNames, publicLink } from "@/shared/profile-links";
import { profileInitials } from "@/shared/profile-initials";
const Context = createContext<Profile | null>(null);
export function useProfile() {
  const p = useContext(Context);
  if (!p) throw new Error("Chybí kontext profilu.");
  return p;
}
export function ProfileShell({ id }: { id: number }) {
  useIdentity();
  if (!Number.isSafeInteger(id) || id <= 0)
    return <Notice>Neplatné ID profilu.</Notice>;
  if (!canManageProfile(id))
    return <Navigate to="/admin/profily" search={{ denied: true }} />;
  return <ProfileContent key={id} id={id} />;
}
function ProfileContent({ id }: { id: number }) {
  const tabs = useRef<HTMLElement>(null);
  const pathname = useLocation({ select: (location) => location.pathname });
  const query = useQuery({
    queryKey: keys.profile(id),
    queryFn: ({ signal }) => profile(id, signal),
  });
  useEffect(() => {
    const active = tabs.current?.querySelector<HTMLElement>(
      '[data-status="active"]',
    );
    if (active && tabs.current)
      tabs.current.scrollLeft = active.offsetLeft - tabs.current.offsetLeft;
  }, [pathname, query.data]);
  if (query.isPending) return <p role="status">Načítám profil…</p>;
  if (query.error)
    return (
      <>
        <ErrorMessage error={query.error} />
        <Link to="/admin/profily">Zpět na profily</Link>
      </>
    );
  const p = query.data;
  return (
    <Context.Provider value={p}>
      <div className="breadcrumbs">
        <Link to="/admin/profily">Profily</Link>
        <span aria-hidden="true">›</span>
        <span>{p.name}</span>
      </div>
      <div className="page-header profile-heading">
        <div className="profile-identity">
          <span className="profile-monogram" aria-hidden="true">
            {profileInitials(p.name)}
          </span>
          <div>
            <h1>{p.name}</h1>
            {p.parent && (
              <p>
                Rodič:{" "}
                {canManageProfile(p.parent) ? (
                  <Link
                    to="/admin/profily/$profileId/prehled"
                    params={{ profileId: String(p.parent) }}
                  >
                    Profil #{p.parent}
                  </Link>
                ) : (
                  <span>Profil #{p.parent}</span>
                )}
              </p>
            )}
            <div className="toolbar">
              <span className="badge">{typeNames[p.type]}</span>
              <ProfileStatus status={p.status} />
            </div>
          </div>
        </div>
        {publicLink(p) && (
          <a
            className="button secondary"
            href={publicLink(p)!}
            target="_blank"
            rel="noreferrer"
          >
            Veřejný profil
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        )}
      </div>
      <nav ref={tabs} className="tabs" aria-label="Profilové záložky">
        {(
          [
            { path: "prehled", label: "Přehled" },
            { path: "data", label: "Data" },
            { path: "api", label: "API" },
            { path: "logy", label: "Logy importů" },
            { path: "spravci", label: "Správci" },
            { path: "nastaveni", label: "Nastavení" },
            { path: "podprofily", label: "Podprofily" },
          ] as const
        ).map((tab) => (
          <Link
            key={tab.path}
            to={"/admin/profily/$profileId/" + tab.path}
            params={{ profileId: String(id) }}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <Outlet />
    </Context.Provider>
  );
}
