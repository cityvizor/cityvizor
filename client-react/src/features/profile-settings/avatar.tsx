import { FilePicker } from "@/components/ui/file-picker";
import { profileInitials } from "@/shared/profile-initials";
import { useState } from "react";
import type { Profile } from "@/api/types";
import { profile } from "@/api/profiles";
import { request, json } from "@/api/http";
import { keys } from "@/api/query-keys";
import { queryClient } from "@/app/providers";
import { Button, Confirm, ErrorMessage } from "@/components/ui/primitives";
export function Avatar({ profile: p }: { profile: Profile }) {
  const [file, setFile] = useState<File>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(),
    [version, setVersion] = useState(0),
    [deleting, setDeleting] = useState(false),
    [imageFailed, setImageFailed] = useState(false);
  async function refresh() {
    const saved = await profile(p.id);
    queryClient.setQueryData(keys.profile(p.id), saved);
    await queryClient.invalidateQueries({ queryKey: keys.profiles });
    setVersion(Date.now());
    setImageFailed(false);
  }
  return (
    <section className="card">
      <h2>Znak profilu</h2>
      {p.avatarType && !imageFailed ? (
        <img
          className="avatar"
          onError={() => setImageFailed(true)}
          alt={"Znak " + p.name}
          src={
            (p.avatarUrl || "/api/admin/profiles/" + p.id + "/avatar") +
            "?v=" +
            version
          }
        />
      ) : (
        <span className="initials" aria-label="Iniciály profilu">
          {profileInitials(p.name)}
        </span>
      )}
      <FilePicker
        label="Soubor znaku (nejvýše 1 MiB)"
        accept=".png,.jpg,.jpe,.jpeg,.gif,.svg"
        file={file}
        onChange={setFile}
        disabled={busy}
      />
      <ErrorMessage error={error} />
      <div className="toolbar">
        <Button
          disabled={busy || !file}
          onClick={async () => {
            if (!file) return;
            setError(null);
            if (
              file.size > 1048576 ||
              !/\.(png|jpg|jpe|jpeg|gif|svg)$/i.test(file.name)
            ) {
              setError(
                new Error(
                  "Povolen je PNG, JPG, JPE, JPEG, GIF nebo SVG do 1 MiB.",
                ),
              );
              return;
            }
            setBusy(true);
            try {
              const body = new FormData();
              body.set("avatar", file);
              await request(
                "/api/admin/profiles/" + p.id + "/avatar",
                { method: "PUT", body },
                "text",
              );
              await refresh();
              setFile(undefined);
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          Nahrát znak
        </Button>
        <Button
          disabled={busy || !p.avatarType}
          variant="danger"
          onClick={() => setDeleting(true)}
        >
          Smazat znak
        </Button>
      </div>
      {deleting && (
        <Confirm
          title="Smazat znak?"
          description={
            "Odstranit znak profilu " +
            p.name +
            ". Rozpracované údaje zůstanou zachované."
          }
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await request(
              "/api/admin/profiles/" + p.id + "/avatar",
              json("DELETE"),
              "text",
            );
            await refresh();
          }}
        />
      )}
    </section>
  );
}
