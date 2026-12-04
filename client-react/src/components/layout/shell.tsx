import { Dialog } from "@base-ui/react/dialog";
import { Link, Outlet, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  Building2,
  Users,
  LogOut,
  Menu,
  LayoutDashboard,
  Upload,
} from "lucide-react";
import { useIdentity, hasAccess, hasRole, logout } from "@/auth/auth-store";
import { Button, Notice } from "@/components/ui/primitives";
import { useAssignedProfiles } from "@/features/profiles/use-assigned-profiles";
export function Shell() {
  const identity = useIdentity();
  const { mainProfiles, loading, error } = useAssignedProfiles();
  const [open, setOpen] = useState(false);
  if (!identity) return <Navigate to="/login" />;
  if (!hasAccess())
    return (
      <main className="login">
        <Notice>Tento účet nemá přístup do administrace.</Notice>
        <Button onClick={logout}>Odhlásit</Button>
      </main>
    );
  const admin = hasRole("admin");
  const navigation = (
    <nav
      className={admin ? undefined : "assigned-profile-nav"}
      onClick={() => setOpen(false)}
    >
      {admin ? (
        <>
          <Link to="/admin/prehled" search={{ focus: "all" }}>
            <LayoutDashboard size={19} />
            Přehled
          </Link>
          <Link to="/admin/profily">
            <Building2 size={19} />
            Profily
          </Link>
          <Link to="/admin/importy" search={{ status: "all", latest: false }}>
            <Upload size={19} />
            Importy dat
          </Link>
          <Link to="/admin/spravci">
            <Users size={19} />
            Správci
          </Link>
        </>
      ) : (
        <>
          <span className="nav-section-label">Moje profily</span>
          {loading && <small role="status">Načítám profily…</small>}
          {error && !mainProfiles.length && (
            <small>Profily se nepodařilo načíst.</small>
          )}
          {mainProfiles.length > 1 && (
            <Link to="/admin/prehled" search={{ focus: "all" }}>
              <LayoutDashboard size={19} />
              Přehled
            </Link>
          )}
          {mainProfiles.map((profile) => (
            <Link
              key={profile.id}
              to="/admin/profily/$profileId"
              params={{ profileId: String(profile.id) }}
            >
              <Building2 size={19} />
              <span>{profile.name}</span>
            </Link>
          ))}
        </>
      )}
    </nav>
  );
  return (
    <div className="app">
      <aside className="sidebar">
        {" "}
        <a className="brand" href="/">
          city<span>vizor</span>
          <small>Administrace</small>
        </a>
        {navigation}
        <div className="sidebar-bottom">
          <strong>{identity.login}</strong>
          <small>{admin ? "Globální administrátor" : "Správce profilů"}</small>
          <a href="/admin/">Původní administrace</a>
          <Button onClick={logout}>
            <LogOut size={16} />
            Odhlásit
          </Button>
        </div>
      </aside>
      <div className="workspace-area">
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <div className="mobile-menu-row">
            <Dialog.Trigger className="button secondary mobile-menu">
              <Menu size={18} /> Menu
            </Dialog.Trigger>
          </div>
          <Dialog.Portal>
            <Dialog.Backdrop className="backdrop" />
            <Dialog.Popup className="nav-drawer">
              <Dialog.Title className="sr-only">
                Navigace administrace
              </Dialog.Title>
              <Dialog.Close
                className="button secondary"
                aria-label="Zavřít menu"
              >
                Zavřít menu ×
              </Dialog.Close>{" "}
              <a className="brand" href="/">
                city<span>vizor</span>
                <small>Administrace</small>
              </a>
              {navigation}
              <div className="sidebar-bottom">
                <strong>{identity.login}</strong>
                <small>
                  {admin ? "Globální administrátor" : "Správce profilů"}
                </small>
                <a href="/admin/">Původní administrace</a>
                <Button onClick={logout}>
                  <LogOut size={16} />
                  Odhlásit
                </Button>
              </div>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
        <main className="workspace">
          <div
            key={JSON.stringify([
              identity.id,
              identity.roles,
              identity.managedProfiles,
            ])}
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
