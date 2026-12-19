# React administrace Cityvizoru

React používá Better Auth a serverové relace. Angular dál používá JWT.
Obě administrace sdílejí účty, role a přiřazení v Cityvizoru.
Veřejné profily, grafy a faktury se otevírají v Angularu.

## Jeden klientský kontejner

**Upraveno 25. 11. 2026:** produkční image `cityvizor/cityvizor-client`
obsahuje Angular i React. Běží jeden nginx v původní službě `client.cityvizor`;
na server se nepřidává kontejner. Angular zachovává původní URL včetně `/admin/`
a `/login`, React používá `/react/`. Obě aplikace sdílejí backend a databázi.

Sestavení z kořene repozitáře:

    docker build -f client/Dockerfile --target prod -t cityvizor-client:local .

Build používá oddělené npm/pnpm závislosti, Node 26 a připnutý pnpm 10.30.1.
Výsledný runtime obsahuje jen nginx a statické soubory obou klientů.
Dockerfile má vlastní allowlist kontextu: posílají se pouze frontendové balíčky,
bez node_modules, dist, testů a lokálních env. Kontext `./client` už nestačí.

Standardní `compose.yml` sestavuje stejný společný image. Vývojový override
`compose.dev.yml` spouští Angular na 4200 a Vite na 5173 jako dva procesy
uvnitř stejného klientského kontejneru. Každý balíček má vlastní zdrojový mount
a node_modules volume. Při ukončení jednoho serveru se ukončí i druhý.
Společná proxy dál vystavuje obě aplikace na http://localhost:4200.

Pro již běžící lokál:

    docker compose -f compose.yml -f compose.dev.yml build client.cityvizor
    docker compose -f compose.yml -f compose.dev.yml up -d --no-deps client.cityvizor
    docker compose -f compose.yml -f compose.dev.yml exec nginx.cityvizor nginx -t
    docker compose -f compose.yml -f compose.dev.yml exec nginx.cityvizor nginx -s reload

Produkční varianta vynechá `compose.dev.yml`. Kvůli změně frontendů
nespouštějte plošné up serveru/workeru: jejich entrypoint provádí migrace
a volba -a při vypnutém Reactu zakládá chybějícího admina. Staré `compose.react*.yml` a samostatný React
Dockerfile byly odstraněné; současný postup je nepotřebuje.

Publish workflow sestavuje stejný původní klientský image z kořene projektu
a reaguje na změny `client/` i `client-react/`. Počet služeb ani název image
se nemění. Tento pracovní stav se sám nepublikuje ani nenasazuje.

## Vývoj Reactu bez Dockeru

Node **26.x**, pnpm **10.30.1** podle packageManager. Přesné závislosti jsou
v package.json a pnpm-lock.yaml. Z kořene repozitáře:

    npx --yes pnpm@10.30.1 --dir client-react install --frozen-lockfile
    npx --yes pnpm@10.30.1 --dir client-react dev

Otevřete http://localhost:5173/react/. Vite předává /api na
http://localhost:4200; jiný backend lze zvolit pomocí
API_PROXY_TARGET=http://localhost:3000. V Compose vývoji je nastavený interní
server.cityvizor:3000. Proměnná patří dev serveru, není v browserovém bundlu.
Před zapnutím Reactu aplikujte migrace a nastavte v API `BETTER_AUTH_URL`
na přesný origin prohlížeče (včetně portu), samostatné `BETTER_AUTH_SECRET`
(alespoň 32 bajtů), `EMAIL_SMTP`, `EMAIL_PORT` a odesílatele `EMAIL_USER`
nebo `BETTER_AUTH_EMAIL_FROM`. Pro přihlášení k SMTP slouží `EMAIL_USER` a
`EMAIL_PASSWORD`. Mimo lokální HTTP použijte HTTPS a nastavte
`BETTER_AUTH_TRUSTED_PROXIES` na IP přímých proxy oddělené čárkami.
Ověřte funkční účet globálního admina ještě před zapnutím příznaku.
`GET /api/public/features/auth` vrací dostupnost Reactu a konfigurace přihlášení.

```sql
UPDATE app.feature_flags SET enabled = true WHERE name = 'react-admin';
```

Při vypnutém flagu přesměruje nové načtení Reactu na `/login`.
Původní přihlašovací formulář je dostupný na společném originu obou klientů.

## Stručné ověření

    pnpm --dir client-react lint
    pnpm --dir client-react format:check
    pnpm --dir client-react build
    npm run test:e2e:react

Build obsahuje TypeScript, není potřeba současně opakovat check-types.
Root nabízí dev:react, build:react, check:react a test:e2e:react.
E2E mají **19 klíčových scénářů** v e2e/admin.spec.ts, e2e/monitoring.spec.ts, e2e/user-assignments.spec.ts a e2e/profile-managers.spec.ts.
Používají stávající
root Playwright/Chromium, dva workery, dot výstup a pouze umělé API fixtures.
Nepotvrzují DB, skutečnou autorizaci ani import workerem. Screenshot a kontext
vznikají jen při selhání v ignorovaném client-react/test-results/.

Příkaz test:e2e:react využije Vite na localhost:5173, nebo jej dočasně spustí.
Pro společný kontejner použijte jeho již běžící origin, například:

    PLAYWRIGHT_BASE_URL=http://localhost:4200 npm run test:e2e:react

URL nesmí obsahovat příponu /react/. Vzhled změněného místa krátce prohlédněte
na desktopu a mobilu. Podrobné matice filtrů, breakpointů a galerie nejsou
součástí běžného testování. Nový test přidávejte jen pro významné nepokryté riziko.

Build generuje souborové routy přes TanStack Router plugin. Ruční úpravy
src/routeTree.gen.ts přepíše generátor; soubor je vynechaný z formátování.
check-types nejprve generuje routy přes Vite. React Compiler není zapnutý;
jeho lint pravidlo o nekompatibilitě RHF/Table je vypnuté, ostatní hooks platí.

## Funkce a hranice

- Profily: hledání, filtry, řazení, založení, metadata čtyř typů, znak a přímé děti.
- Roky: vytvoření, zdroje, viditelnost, export a ověřované mazání.
- CSV/KXX/PBO: vlastní režimy souborů, souhrn a dílčí výsledky.
- Profilová historie, textový log, vydání a hromadné odvolání tokenů.
- Účty: pozvánky, role, explicitní přiřazení, deaktivace a mazání.

Profil se otevírá na `/react/admin/profily/:id/prehled`. První záložka Přehled
ukazuje dostupné roky, letošní rok, poslední chyby roků, dostupné přímé podprofily
a posledních pět úloh. Nečte chráněná data nepřiřazených dětí ani účty.
Nahrát data používá přesně existující letošní rok; chybějící rok se nezakládá.
`/data` a ostatní deep linky zůstávají zachované.

Seznamy filtrují a řadí všechna načtená data před stránkováním 25/50/100.
Pod 768 px používají profily, účty a roky karty se společným stavem řazení;
sidebar je od 1024 px, níže modal Menu. Vedlejší akce jsou v nabídce řádku,
Nahrát data přímo u roku. Nastavení je jeden formulář v pojmenovaných kartách;
znak se ukládá samostatně. Průvodce má pět kroků a udržuje aktivní krok ve výřezu.
Vzhled vychází z dodaných HTML prototypů; používají se lokální váhy Inter.

Stávající uživatelé zadávají své jméno a heslo i v Reactu. Při prvním
přihlášení se automaticky vytvoří propojená identita. V Zabezpečení účtu
si ověří e-mail pro obnovu hesla. Po změně nebo obnově hesla v Reactu
či zapnutí dobrovolného MFA skončí přístup daného účtu do Angularu.
Nové účty zve globální admin v Reactu. Přihlašují se pouze tam e-mailem.

React kontroluje relaci přes `/api/account/me` při návratu do okna,
změně relace v jiné kartě a každou minutu. Přihlášení v Angularu je nezávislé.
API ověřuje aktuální práva z databáze při každém chráněném požadavku.

API nepodporuje PATCH rozpočtového CSV ani názvů analytických účtů PBO.
Účet a přiřazení se ukládají společně. Přijetí souboru
není dokončení importu; přijaté ani nejisté úlohy se automaticky neopakují.
Export není úplná záloha. Odvolání tokenů je hromadné. Oba klienti používají
tutéž DB, takže návrat starého image nevrací změny dat.

Globální admin má od 28. 11. 2026 navíc Přehled (`/admin/prehled`) a Importy dat
(`/admin/importy`) se souhrny, filtry, stránkováním a detailem průběhu. Vyžadují
rozšířený backend: GET /api/admin/overview, /api/admin/imports a detail /:id,
chráněné právem admin-monitoring:read pouze pro admina. Ostatní role tyto
položky ani data nemají. Nasazení zůstává v jednom klientském kontejneru.

**Načítání přiřazení bez závislosti na novém seznamovém API — ověřeno 29. 11. 2026:** pokud GET `/api/admin/users` nevrátí profilovému správci pole
managedProfiles, klient je doplní z již existujícího GET `/api/admin/users/:id`.
Detaily čte nejvýše čtyřmi souběžnými požadavky a jen pro chybějící přiřazení
u role profile-admin. Admin ani účet bez správcovství doplňkové GET nepotřebuje.
Nové hromadné pole je pouze optimalizace; starší backend je dál podporovaný.
Prázdné potvrzené pole znamená Žádný přiřazený profil. Pouze skutečné selhání
načtení zobrazí chybu s pokynem načíst stránku znovu, ostatní účty zůstanou zobrazené.
Nové načtení stránky doplňkové čtení zopakuje. Chybějící pole už samo o sobě není důvodem
pro text „Přiřazení není dostupné“.

Od 1. 12. 2026 má Přehled v hlavním menu také správce profilů. URL /admin/prehled
volí podle role globální dashboard nebo souhrn přímo přiřazených profilů.
Správcův Přehled používá původní GET profilů a jejich roků s nejvýše čtyřmi
souběžnými čteními; nepoužívá globální API a nepotřebuje nový backend.
Importy dat a Správci zůstávají jen globálnímu adminovi.

Profilová záložka Správci (ověřeno 2. 12. 2026) na
`/react/admin/profily/:profileId/spravci` uvádí pouze přímo přiřazené správce s rolí profile-admin. Vyžaduje nový GET `/api/admin/profiles/:profile/managers`, který je
součástí této změny backendu; pod omezenou rolí nečte globální účty.
Profilový správce má seznam pouze ke čtení, globální admin může otevřít editor
účtu. Změny a smazání účtů invalidují cache profilových seznamů správců.

Běžná tlačítka Obnovit/Obnovit přehled byla 2. 12. 2026 odstraněna ze sekcí.
Obnovit log v detailovém dialogu a invalidace po zápisech zůstávají zachované.

Přehled profilu má od 2. 12. 2026 kartu Chybné importy a stav dat Přímých
podprofilů. Nové API GET `/api/admin/profiles/:profile/subprofiles-summary`
vrací jen souhrn přímých dětí pod ACL rodiče; neuděluje práva k jejich správě.
Zelený/červený štítek hodnotí aktuální kalendářní rok a nenulovou platnost dat
obcí a PO, ostatní typy vynechává. Nulový rozsah a chyba mají neutrální stav.

Hlavní Přehled správce od 2. 12. 2026 upřednostňuje hlavní profily (parent=null)
před podprofily: horní souhrn rozlišuje oba počty a podněty jsou v tomto pořadí
seskupené ještě před omezením prvních osmi. Sekce Moje profily se nevrací.
