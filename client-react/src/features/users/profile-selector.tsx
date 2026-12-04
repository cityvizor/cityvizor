import { Pagination, normalize } from "@/components/ui/data-table";
import { ActionMenu } from "@/components/ui/action-menu";
import { useState } from "react";
import type { Profile } from "@/api/types";
import { Button, Field, Modal } from "@/components/ui/primitives";
export function ProfileSelector({
  profiles,
  ids,
  onChange,
  onClose,
}: {
  profiles: Profile[];
  ids: number[];
  onChange: (ids: number[]) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0),
    [size, setSize] = useState(25);
  const filtered = [...profiles]
    .filter((p) => normalize(p.name).includes(normalize(filter)))
    .sort((a, b) => a.name.localeCompare(b.name, "cs") || a.id - b.id);
  function update(values: number[], add: boolean) {
    const set = new Set(ids);
    values.forEach((id) => (add ? set.add(id) : set.delete(id)));
    onChange([...set]);
  }
  return (
    <Modal title="Explicitní přiřazení profilů" open onClose={onClose}>
      <p>
        Změny jsou součástí návrhu. Na server je odešle až Uložit účet. Děti se
        nepřiřazují děděním.
      </p>
      <Field label="Hledat profil">
        <input
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
        />
      </Field>
      <p className="muted">Spravované profily: {ids.length}</p>
      <div className="selector-list">
        {filtered.slice(page * size, (page + 1) * size).map((p) => (
          <div className="selector-row" key={p.id}>
            <label>
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={(e) => update([p.id], e.target.checked)}
              />
              {p.name}
            </label>
            {profiles.some((x) => x.parent === p.id) && (
              <ActionMenu
                label={"Přiřazení podprofilů " + p.name}
                actions={[
                  {
                    label: "Přidat přímé podprofily",
                    onClick: () =>
                      update(
                        profiles
                          .filter((x) => x.parent === p.id)
                          .map((x) => x.id),
                        true,
                      ),
                  },
                  {
                    label: "Odebrat přímé podprofily",
                    onClick: () =>
                      update(
                        profiles
                          .filter((x) => x.parent === p.id)
                          .map((x) => x.id),
                        false,
                      ),
                  },
                ]}
              />
            )}
          </div>
        ))}
      </div>
      <Pagination
        page={page}
        size={size}
        count={filtered.length}
        total={profiles.length}
        onPage={setPage}
        onSize={(n) => {
          setSize(n);
          setPage(0);
        }}
      />

      <footer>
        <Button onClick={onClose}>Hotovo – zpět do návrhu</Button>
      </footer>
    </Modal>
  );
}
