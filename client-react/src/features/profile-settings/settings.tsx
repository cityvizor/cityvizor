import { Avatar } from "./avatar";
import { useState, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useProfile } from "@/features/profiles/profile-shell";
import { profiles, profile, options, patchProfile } from "@/api/profiles";
import { request } from "@/api/http";
import type { Profile, Option } from "@/api/types";
import { keys } from "@/api/query-keys";
import { queryClient } from "@/app/providers";
import {
  Field,
  Button,
  ErrorMessage,
  Notice,
} from "@/components/ui/primitives";
import { typeNames } from "@/shared/profile-links";
import { useDirty } from "@/shared/use-dirty";
const numeric = z
  .union([z.literal(""), z.coerce.number<number>().finite()])
  .nullable();
const schema = z.object({
  name: z.string().trim().min(1, "Vyplňte název."),
  url: z.string().trim().min(1, "Vyplňte adresu."),
  popupName: z.string(),
  ico: z.string(),
  databox: z.string(),
  edesky: numeric,
  gpsX: numeric,
  gpsY: numeric,
  type: z.enum(["municipality", "pbo", "external", "empty"]),
  status: z.enum(["visible", "hidden", "pending", "preview"]),
  sumMode: z.enum(["complete", "visible"]),
  parent: z.string(),
  sectionId: z.string(),
  pboCategoryId: z.string(),
  excludeInternalTransfers: z.boolean(),
});
type Values = z.input<typeof schema>;
function initial(p: Profile): Values {
  return {
    name: p.name,
    url: p.url,
    popupName: p.popupName || "",
    ico: p.ico || "",
    databox: p.databox || "",
    edesky: p.edesky ?? "",
    gpsX: p.gpsX ?? "",
    gpsY: p.gpsY ?? "",
    type: p.type,
    status: p.status,
    sumMode: p.sumMode || "complete",
    parent: String(p.parent ?? ""),
    sectionId: String(p.sectionId ?? ""),
    pboCategoryId: String(p.pboCategoryId ?? ""),
    excludeInternalTransfers: p.excludeInternalTransfers || false,
  };
}
export function Settings() {
  const p = useProfile();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: initial(p),
  });
  const dirty = form.formState.isDirty;
  useDirty(dirty);
  const [error, setError] = useState<unknown>(),
    [message, setMessage] = useState("");
  const type = form.watch("type");
  const flag = useQuery({
    queryKey: ["features"],
    queryFn: ({ signal }) =>
      request<Record<string, boolean>>("/api/public/features", { signal }),
  });
  const categories = useQuery({
    queryKey: keys.options("pbo-categories"),
    queryFn: ({ signal }) => options("pbo-categories", signal),
  });
  const categoryInitialized = useRef(false);
  useEffect(() => {
    if (
      type === "pbo" &&
      categories.data?.length &&
      !categoryInitialized.current
    ) {
      categoryInitialized.current = true;
      if (!form.getValues("pboCategoryId"))
        form.setValue("pboCategoryId", String(categories.data[0].id));
    }
  }, [type, categories.data, form]);
  const sections = useQuery({
    queryKey: keys.options("sections"),
    queryFn: ({ signal }) => options("sections", signal),
  });
  const parents = useQuery({
    queryKey: keys.profiles,
    queryFn: ({ signal }) => profiles(signal),
  });
  const publicParents = useQuery({
    queryKey: ["public-profiles"],
    queryFn: ({ signal }) =>
      request<Profile[]>("/api/public/profiles", { signal }),
  });
  const all = Array.from(
    new Map(
      [...(publicParents.data || []), ...(parents.data || [])].map((x) => [
        x.id,
        x,
      ]),
    ).values(),
  );
  const parentOptions = all.filter((x) => {
    if (
      x.id === p.id ||
      x.type !== "municipality" ||
      (type === "municipality" && x.parent)
    )
      return false;
    const visited = new Set<number>();
    let cursor: Profile | undefined = x;
    while (cursor?.parent) {
      if (cursor.parent === p.id || visited.has(cursor.parent)) return false;
      visited.add(cursor.parent);
      cursor = all.find((y) => y.id === cursor?.parent);
    }
    return true;
  });
  const transfer =
    flag.data?.["exclude-internal-transfers"] === true &&
    type === "municipality";
  return (
    <>
      <form
        className="settings-form"
        onSubmit={form.handleSubmit(async (values) => {
          const submitted = form.getValues();
          setError(null);
          setMessage("");
          try {
            if (values.type === "external") {
              const u = new URL(values.url);
              if (!["http:", "https:"].includes(u.protocol))
                throw new Error("Externí adresa musí být HTTP(S).");
            }
            const dto: Partial<Profile> = {
              name: values.name,
              url: values.url,
              type: values.type,
              status: values.status,
              sumMode: values.sumMode,
              popupName: values.popupName || null,
              ico: values.ico || null,
              databox: values.databox || null,
              edesky: values.edesky === "" ? null : values.edesky,
              gpsX: values.gpsX === "" ? null : values.gpsX,
              gpsY: values.gpsY === "" ? null : values.gpsY,
              parent: values.parent ? Number(values.parent) : null,
              sectionId: values.sectionId ? Number(values.sectionId) : null,
              pboCategoryId: values.pboCategoryId || null,
              ...(transfer
                ? { excludeInternalTransfers: values.excludeInternalTransfers }
                : {}),
            };
            await patchProfile(p.id, dto);
            const saved = await profile(p.id);
            if (
              Object.entries(dto).some(
                ([key, value]) => saved[key as keyof Profile] !== value,
              )
            )
              throw new Error(
                "Znovu načtené nastavení neodpovídá návrhu. Návrh zůstal zachovaný; ověřte skutečný stav před opakováním.",
              );
            queryClient.setQueryData(keys.profile(p.id), saved);
            await queryClient.invalidateQueries({ queryKey: keys.profiles });
            const confirmed = initial(saved);
            const current = form.getValues();
            const newer = Object.keys(current).some(
              (key) =>
                !Object.is(
                  current[key as keyof Values],
                  submitted[key as keyof Values],
                ),
            );
            const merged = Object.fromEntries(
              Object.entries(current).map(([key, value]) => [
                key,
                Object.is(value, submitted[key as keyof Values])
                  ? confirmed[key as keyof Values]
                  : value,
              ]),
            ) as Values;
            // Potvrzená data jsou základ; novější vstupy zůstanou dirty vůči němu.
            form.reset(confirmed);
            if (newer) form.reset(merged, { keepDefaultValues: true });
            setMessage(
              newer
                ? "Odeslané změny jsou uložené. Ve formuláři zbývají další neuložené změny."
                : "Nastavení uloženo a znovu načteno.",
            );
          } catch (e) {
            setError(e);
          }
        })}
      >
        <h2 className="sr-only">Nastavení profilu</h2>
        <section className="form-section">
          <h3>Identita</h3>
          <div className="grid settings-identity">
            {(["name", "popupName", "url", "ico", "databox"] as const).map(
              (key, i) => (
                <Field
                  key={key}
                  label={
                    [
                      "Název",
                      "Název v rozcestníku",
                      "Adresa / externí URL",
                      "IČO",
                      "Datová schránka",
                    ][i]
                  }
                  error={form.formState.errors[key]?.message}
                >
                  <input {...form.register(key)} />
                </Field>
              ),
            )}
          </div>
          <p className="field-hint">Změna adresy nevytváří přesměrování.</p>
        </section>
        <section className="form-section">
          <h3>Typ a zařazení</h3>
          <div
            className={
              type === "pbo"
                ? "grid settings-placement has-category"
                : "grid settings-placement"
            }
          >
            <Field label="Typ">
              <select {...form.register("type")}>
                {Object.entries(typeNames).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Rodič">
              <select {...form.register("parent")} value={form.watch("parent")}>
                <option value="">Bez rodiče</option>
                {form.watch("parent") &&
                  !parentOptions.some(
                    (x) => String(x.id) === form.watch("parent"),
                  ) && (
                    <option value={form.watch("parent")}>
                      Profil #{form.watch("parent")} (uložený rodič)
                    </option>
                  )}
                {parentOptions.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </Field>
            <OptionField
              label="Sekce na úvodní stránce"
              values={sections.data}
              selected={form.watch("sectionId")}
              register={form.register("sectionId")}
            />
            {type === "pbo" && (
              <OptionField
                label="Kategorie PBO"
                values={categories.data}
                selected={form.watch("pboCategoryId")}
                register={form.register("pboCategoryId")}
              />
            )}
          </div>
          <p className="field-hint">Změna typu nepřevádí nahraná data.</p>
        </section>
        <section className="form-section">
          <h3>Zobrazení na webu</h3>
          <fieldset className="settings-choices">
            <legend className="sr-only">Viditelnost</legend>
            {[
              {
                value: "visible",
                name: "Veřejný",
                hint: "Viditelný profil na veřejném webu.",
              },
              {
                value: "hidden",
                name: "Skrytý",
                hint: "Profil je skrytý ve veřejné prezentaci.",
              },
              {
                value: "pending",
                name: "Připravovaný",
                hint: "Připravovaný profil; data mohou být veřejná.",
              },
              {
                value: "preview",
                name: "Náhled",
                hint: "Dostupnost přes odkaz, bez ochrany přístupu.",
              },
            ].map((option) => (
              <label className="settings-choice" key={option.value}>
                <input
                  type="radio"
                  value={option.value}
                  {...form.register("status")}
                />
                <span>
                  <strong>{option.name}</strong>
                  <small>{option.hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="field-hint">
            Zařazení do navigace a viditelnost jednotlivých roků se nastavují
            samostatně.
          </p>
        </section>
        <section className="form-section">
          <h3>Výpočty a součty</h3>
          <fieldset className="settings-choices calculation-choices">
            <legend className="sr-only">Položky zahrnuté do součtů</legend>
            {[
              {
                value: "complete",
                name: "Všechny položky",
                hint: "Součty zahrnují celý rozpočet.",
              },
              {
                value: "visible",
                name: "Pouze viditelné položky",
                hint: "Skryté položky se do součtů nezahrnou.",
              },
            ].map((option) => (
              <label className="settings-choice" key={option.value}>
                <input
                  type="radio"
                  value={option.value}
                  {...form.register("sumMode")}
                />
                <span>
                  <strong>{option.name}</strong>
                  <small>{option.hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {transfer && (
            <label className="toggle-setting">
              <input
                aria-label="Vyloučit vlastní převody"
                type="checkbox"
                {...form.register("excludeInternalTransfers")}
              />
              <span>
                <strong>Vyloučit vlastní převody</strong>
                <small>
                  Nezahrnovat převody mezi vlastními účty a fondy do součtů.
                </small>
              </span>
            </label>
          )}
        </section>
        <section className="form-section">
          <h3>Další údaje</h3>
          <div className="grid settings-numbers">
            {(["edesky", "gpsX", "gpsY"] as const).map((key, i) => (
              <Field
                key={key}
                label={["eDesky – ID", "GPS X", "GPS Y"][i]}
                error={form.formState.errors[key]?.message}
              >
                <input type="number" step="any" {...form.register(key)} />
              </Field>
            ))}
          </div>
        </section>
        {["visible", "pending"].includes(form.watch("status")) &&
          !form.watch("parent") &&
          !form.watch("sectionId") && (
            <Notice>
              Profil bez rodiče a sekce není zařazený do navigace.
            </Notice>
          )}
        <ErrorMessage
          error={
            error ||
            categories.error ||
            sections.error ||
            parents.error ||
            publicParents.error
          }
        />
        {message && <Notice>{message}</Notice>}
        <footer className="form-actions">
          <span>{dirty ? "Neuložené změny" : "Všechny změny uložené"}</span>
          <Button
            disabled={form.formState.isSubmitting}
            onClick={() => {
              form.reset(initial(p));
              setMessage("");
            }}
          >
            Zahodit
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={form.formState.isSubmitting || !dirty}
          >
            Uložit nastavení
          </Button>
        </footer>
      </form>
      <Avatar profile={p} />
    </>
  );
}
function OptionField({
  label,
  values,
  selected,
  register,
}: {
  label: string;
  values?: Option[];
  selected: string;
  register: ReturnType<ReturnType<typeof useForm<Values>>["register"]>;
}) {
  return (
    <Field label={label}>
      <select {...register} value={selected}>
        <option value="">Nevybráno</option>
        {selected && !values?.some((x) => String(x.id) === selected) && (
          <option value={selected}>Uložená hodnota {selected}</option>
        )}
        {values?.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
