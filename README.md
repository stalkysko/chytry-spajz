# Chytrý špajz V001

Offline-first PWA v češtině pro kamerovou evidenci zásob. Bez placených API, bez SDK, bez CDN a bez externí inference. Jedna domácnost, primární zapisující stanice a rodinný náhled na iOS / Androidu. Datum vydání: 20. 12. 2026.

## Co je v první verzi

- Přední kamera (požadavek `facingMode: user`), živý výřez, probuzení displeje, pokud prohlížeč podporuje Screen Wake Lock.
- Teach: vlastní fotografie z kamery nebo souborů (max. 20 na produkt), název, kategorie, umístění, jednotka, velikost balení, minimum, EAN/UPC, nejbližší expirace.
- Lokální obrazová klasifikace porovnáváním barevných histogramů, prostorových příznaků a gradientů s referencemi, odmítnutí podobných kandidátů. EAN-13 dekódování z vodorovných řádků i bez nativního BarcodeDetector API; další formáty jen pokud je poskytuje prohlížeč. Skóre podobnosti není pravděpodobnost správnosti. Není zde předtrénovaná hluboká neuronová síť ani OCR.
- Průhledné nádoby: porovnání aktuálního obrazu s naučeným prázdným a plným stavem. Algoritmus hledá přechod mezi oblastmi připomínajícími oba referenční stavy. Množství = odhad podílu × zadaná kapacita (pro pravidelnou nádobu a přibližně stálou hustotu). Nízký kontrast nebo špatně shodný obraz může odhad odmítnout. Ruční korekce vždy dostupná. Jedna unikátní nádoba na položku, nikoli libovolně mnoho nádob jednoho typu.
- Vložení, odebrání, přepsání stavu, historie posledních 1000 změn, vrácení poslední změny množství. U nádoby Vložit/Aktualizovat nastavuje změřený stav, Odebrat nastavuje nulu.
- Automatické zapsání po stabilním výsledku, zvukové potvrzení, detekce prázdného pozadí a blokace dalšího záznamu, dokud není pozadí znovu viditelné (nebo uživatel vědomě odblokuje cyklus). Pro vizuální automatické potvrzení minimálně 3 reference. Při měření nádoby je vyžadována dostatečná kvalita odhadu. Pro automat je nutné nejdřív naučit prázdné pozadí.
- Nákupní seznam podle minimální zásoby a vlastní položky; evidence nejbližší expirace, ne jednotlivých šarží. Vyhledávání a filtrování.
- IndexedDB, Service Worker pro cache aplikace, ruční záloha JSON včetně fotografií a kalibrací. Lokální data prohlížeče nejsou totéž co systémová záloha a mohou být smazána.
- Supabase REST: přihlášení e-mail/heslo, synchronizace inventáře, historie (posledních 500) a nákupního seznamu do soukromé domácnosti. Pouze veřejný klíč. Žádné referenční snímky ani kalibrace do cloudu. Revize a explicitní řešení konfliktů bez automatického přepsání neodeslaných změn.
- Role owner (Martin) a viewer (Zuzka), RLS pravidla na databázi, serverová kontrola. Při přihlášení se zařízení otevře jako čtecí; pouze owner může přepnout na zapisující stanici. Náhled synchronizuje každých 15 s při aktivní aplikaci. Offline zobrazí poslední načtená data, ne živé změny.

## 1. Lokální test na PC (bez účtů)

Rozbal ZIP. Spusť `START_LOCAL_WINDOWS.bat` (potřebuje nainstalovaný Python 3) nebo `python -m http.server 8765 --bind 127.0.0.1` v této složce. Otevři http://localhost:8765/. Pro kameru musí stránka běžet na localhost nebo přes HTTPS, nikoli z `file://`. Pro iPhone použij GitHub Pages. Web nevyžaduje sestavování ani stahování knihoven.

## 2. Bezplatný hosting přes GitHub Pages

1. Na https://github.com/new založ veřejný repozitář `chytry-spajz` (GitHub Free). Veřejný je pouze program; rodinná data a hesla do repozitáře nepatří.
2. Nahraj do KOŘENE repozitáře soubory `index.html`, `style.css`, `app.js`, `vision.js`, `store.js`, `cloud.js`, `sw.js`, `manifest.webmanifest`, oba PNG a `.nojekyll`. Volitelně také dokumentaci a testy. ZIP nenahrávej jako jediný soubor. Všechna jména přesně zachovej.
3. V Settings → Pages zvol Deploy from a branch, `main`, `/(root)` a Save. Po nasazení zkopíruj skutečnou HTTPS adresu z Pages, typicky `https://UZIVATEL.github.io/chytry-spajz/`.
4. Otevři adresu v Safari na iPhonu, povol kameru. V nabídce sdílení přidej na plochu. Nech obrazovku aktivní, případně použij asistovaný přístup. Android: Chrome → nabídka → Přidat na plochu / Nainstalovat aplikaci.
5. Aktualizace: měnit soubory v repozitáři a při každém vydání změnit číslo CACHE v `sw.js`, aby se aktualizoval offline balíček.

## 3. Bezplatná cloudová databáze (Supabase)

Pro běžnou lokální kameru není tato část nutná. Pro vzdálený náhled ano. Založení projektu a uživatelů musí provést vlastník účtu (nejsou součástí tohoto ZIPu). Cena 0 Kč při splnění limitů Free, jejichž podmínky se mohou měnit. Neaktivní Free projekt může být pozastaven; synchronizace potom počká.

1. Otevři https://supabase.com/dashboard, přihlas se a vytvoř nový projekt `chytry-spajz` v evropském regionu a na Free plánu. Heslo databáze neposílej a nevkládej do aplikace.
2. V SQL Editor vytvoř New query, vlož celý obsah `docs/supabase.sql`, spusť.
3. V Authentication → Users vytvoř dvě e-mailové identity s různými silnými hesly. Pro soukromou domácnost použij administrátorské vytvoření potvrzených účtů. Zakaž veřejné registrace, pokud je nechceš. Zuzce dej její vlastní přihlašovací údaje soukromě.
4. Zkopíruj UUID obou uživatelů ze seznamu Authentication / Users. V SQL Editor spusť (nahraď obě UUID skutečnými hodnotami):

```sql
insert into public.household_members(user_id,role) values
('UUID_MARTIN'::uuid,'owner'),
('UUID_ZUZKA'::uuid,'viewer');
```

5. Z informací o projektu / Connect / API Keys zkopíruj Project URL `https://....supabase.co` a **Publishable key** (případně starší `anon` key). NIKDY `service_role`, `secret` key, heslo databáze, ani token účtu. Aplikace odmítá známé tajné klíče a vyžaduje běžnou HTTPS Supabase URL.
6. Na stanici v aplikaci Nastavení vlož URL, veřejný klíč a svůj e-mail s heslem. Přihlas se. Režim zařízení změň na **Stanice špajzu – zapisuje**. Při prvním připojení k prázdné databázi se lokální zásoby nahrají; jinak je nutné vyřešit případný konflikt.
7. Klikni Kopírovat odkaz pro rodinu a pošli jej Zuzce. Odkaz obsahuje pouze veřejné připojovací údaje v URL fragmentu, nikoli hesla, tokeny ani zásoby. Zuzka jej otevře na Androidu a přihlásí se svým účtem. Povolí se pouze čtení zásob, nákupního seznamu a historie. Po přidání na plochu přihlášená relace zůstává u stejného úložiště prohlížeče, pokud ji prohlížeč nesmaže.
8. V případě konfliktu před přepsáním exportuj místní zálohu. Převzetí cloudu zachová místní fotografie pouze u shodných ID produktů; ruční nahrazení cloudu může zahodit dálkové úpravy. V001 je navržena pro jednu zapisující stanici, nikoli paralelní editaci na více zařízeních.

### Bezpečnost a soukromí

Anonymní uživatel nemá přístup k tabulkám. Ověřený uživatel vidí pouze vlastní členství a data domácnosti, pokud je na seznamu členů. Viewer nemá povolený zápis přes RLS; UI jeho zápis rovněž blokuje. Revize brání běžnému přepisu zastaralým stavem. Hesla se neukládají, pouze obnovitelné přihlašovací tokeny jsou v IndexedDB. Ochrana telefonu zůstává důležitá. Odhlášení vymaže zde uloženou relaci a cloudovou cache. Odebrání člena zabrání novým požadavkům, ale nezaručuje smazání již stažených kopií na jeho zařízení. Nikdy neposílej databázové heslo. Live API a pravidla RLS je nutné ověřit na skutečném projektu před používáním.

## 4. První učení na iPhonu

1. Připevni iPhone s předním fotoaparátem směrem k uživateli, ideálně v místě s konstantním světlem. Zapni kameru, ověř skutečný výběr přední kamery. V prohlížeči nemusí být `facingMode` zaručený na všech zařízeních. Bez předmětu klikni Naučit prázdné pozadí.
2. Knihovna → Naučit. Zadej např. mouka, g, množství jednoho balení 1000 g, minimum 200 g. Zapni kameru v editoru, pořiď 5–15 snímků z typických pohledů; u výrobku se čárovým kódem doplň ověřené číslo. U importované fotky používej těsný středový výřez.
3. Pro dózu zvol Průhledná nádoba. Zadej reálný obsah plné dózy (zvážením), jednotku a minimum. Snímek prázdné a plné dózy pořizuj v totožné pozici, světle, vzdálenosti a natočení; vyplň jí téměř celý rámeček. Ověř v praxi i polovinu a čtvrtinu obsahu. Obě kalibrační fotografie se přidají také mezi reference.
4. V kamerovém režimu vyber Vložit / Odebrat / Aktualizovat. Ukaž předmět. Po rozpoznání ověř název i množství, případně uprav, potvrď a oddal předmět. Automatické potvrzení zapni až po ověření konkrétních produktů. Pokud jsou výrobky vizuálně skoro identické, používej EAN nebo ruční výběr.
5. Nákupní seznam automaticky označuje produkty na nebo pod minimální zásobou. Expirace je nejbližší datum pro produkt; při úpravě zásob ji změň ručně.
6. Pravidelně exportuj JSON zálohu. Po změně telefonu ji importuj v režimu zapisující stanice. Referenční snímky nejsou v cloudu.

## 5. Co je potřeba ověřit

- Fyzický iPhone 15: kamera ve standalone PWA ze Safari, povolení kamery, Wake Lock, dlouhodobý provoz na napájení, teplota, reakční doba a skutečná přesnost na různých potravinách. iOS může kameru zastavit při zamčení / přechodu na pozadí; nepřetržité snímání při zamčeném displeji není podporováno.
- Čárový kód na každém reálném balení; fallback EAN-13 potřebuje dostatečné rozlišení a vodorovné zobrazení. Není zde OCR.
- Reálné nádoby: minimálně 0, 25, 50, 75, 100 procent; hmotnost porovnat s váhou. U nepravidelného průřezu nebo sypkých materiálů není optický objem lineární hmotností. V001 nemá reálnou vícebodovou kalibrační křivku; připravit podle měření v další iteraci.
- Vzdálený přístup Zuzky v Chromu, přístup nepřihlášeného uživatele zamítnut, pokus viewer aktualizovat databázi zamítnut, změna na iPhonu se po synchronizaci ukáže na Androidu, offline změna se po obnově internetu odešle, konflikt nevymaže lokální data.
- Automatikou nedetekujeme směr pohybu skrz dveře ani hlasový povel. Předem vyber operaci. Hlasové povely, gesta, OCR, pokročilá neuronová síť, více šarží, predikce a recepty jsou další iterace, nikoliv hotové funkce této verze.

## Testy vývojáře

`node tests/unit.cjs` — prošel: obrazová klasifikace a odmítnutí shody, kalibrace 0/50/100 %, EAN-13 i obrácený scan, změna zásoby, undo, oddělení soukromých snímků od snapshotu.

`node tests/cloud.cjs` — prošel: simulované REST přihlášení, ověření veřejného klíče, čtení, zápis, konfliktní revize, odmítnutí viewer zápisu v klientu, odhlášení. **Nejde o živý test RLS.**

Syntaxe JS a statické odkazy HTML/manifest/service worker ověřeny. `tests/browser.cjs` obsahuje integrační scénář Playwright (mobilní rozlišení, simulovaná kamera, Teach, operace, offline reload), ale v dodaném prostředí nebyl spustitelný Chromium binární soubor, proto není označen jako prošlý. Po instalaci Playwright a Chromium lze použít `CHROMIUM_PATH` nebo standardní Playwright instalaci. Test potřebuje server na portu 8765. Žádný fyzický iPhone ani Android nebyl použit.
