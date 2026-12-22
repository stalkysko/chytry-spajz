# Chytrý špajz V009

## Každodenní provoz

V Knihovně vytvoř kartu produktu. Pro snadné skenování přidej EAN a 3 až 6 ostrých fotografií obalu zepředu i mírně z boku. Začni se stejnou kamerou a vzdáleností, ze které budeš pak skenovat. Nápisy na etiketě pomohou hlavně u podobných sklenic. Volitelně napiš jedinečné slovo z obalu do pole identifikačních slov.

- **Přidat** nebo **Odebrat** vyber před pohybem výrobku. Ukaž obal v rámečku nebo celý čárový kód. Každé klepnutí dovolí jednu změnu. Fajfka, název a nový stav potvrzují uložení v telefonu.
- **Skenovat** zkouší rozpoznávání bez zápisu a ruší čekající volbu. Ta jinak vyprší po 18 sekundách. Při výměně kamery nebo přerušení skenu zvol akci znovu.
- **Aktualizovat** otevře u balení počet všech kusů. U jedné průhledné nádoby nastav kapacitu a vyfoť prázdnou i plnou nádobu ve stejné poloze. Při rozpoznání nádoby vyber její obsah, vyfoť ji a potvrď aktuální množství. To platí i při odebrání; nulu zvol jen při prázdné nebo celé odebrané nádobě.
- Chybu oprav přes **Nastavení → Vrátit poslední změnu zásoby**, případně přes **Zásoby → Upravit**.
- Na stanici nech v popředí obrazovku Kamera. Stanice žádá systém o udržení displeje a obnovuje přerušenou kameru. iOS může při uzamčení nebo odchodu do pozadí provoz přerušit.

## Rozpoznání a soukromí

Snímky se zpracovávají v telefonu. Porovnává se potisk, tvar a barva s uloženými referencemi, včetně mírného otočení a posunu. Pro automatický zápis je potřeba spolehlivá shoda nejméně dvou různých snímků nebo platný známý kód EAN-8, EAN-13 nebo UPC-A. Procento vyjadřuje podobnost. Doplňkové české OCR se zapíná při slabším výsledku, srovnává rozlišující slova a části slov a vyžádá potvrzení. Pozor na rozmazání a odlesky. Čtení malého kódu usnadní zadní kamera.

Správce v režimu stanice synchronizuje karty, množství, expirace, nákup, posledních 1000 změn a soukromě také reference a kalibrace. Živé video, prázdné pozadí a nastavení daného telefonu zůstávají na zařízení. Při prvním spuštění po aktualizaci otevři původní instalaci s fotkami. V Nastavení zkontroluj počet zálohovaných referencí. Před vymazáním dat prohlížeče je vhodné exportovat i JSON.

Rodinný účet viewer vidí zásoby, nákup, historii a knihovnu referenčních fotek včetně kalibrace. Změny nemůže ukládat. Nepotřebuje kameru. Odkaz s koncovkou `#nahled` otevře na nepřihlášeném telefonu přihlašovací formulář. Aplikace kontroluje revizi v popředí po 7 sekundách a při návratu. Offline uvidíš poslední dostupná data. Při konfliktu obou verzí nejprve exportuj místní zálohu. Ruční výběr jedné verze může zahodit úpravy z druhé.

## Samostatné nasazení

## 1. Lokální test na PC (bez účtů)

Rozbal ZIP. Spusť `START_LOCAL_WINDOWS.bat` (potřebuje nainstalovaný Python 3) nebo `python -m http.server 8765 --bind 127.0.0.1` v této složce. Otevři http://localhost:8765/. Pro kameru musí stránka běžet na localhost nebo přes HTTPS, nikoli z `file://`. Pro iPhone použij GitHub Pages. Web nevyžaduje sestavování ani stahování knihoven.

## 2. Bezplatný hosting přes GitHub Pages

1. Na https://github.com/new založ veřejný repozitář `chytry-spajz` (GitHub Free). Veřejný je pouze program; rodinná data a hesla do repozitáře nepatří.
2. Nahraj celý projekt včetně složky ocr a všech souborů V006. ZIP nenahrávej jako jediný soubor. Všechna jména přesně zachovej.
3. V Settings → Pages zvol Deploy from a branch, `main`, `/(root)` a Save. Po nasazení zkopíruj skutečnou HTTPS adresu z Pages, typicky `https://UZIVATEL.github.io/chytry-spajz/`.
4. Otevři adresu v Safari na iPhonu, povol kameru. V nabídce sdílení přidej na plochu. Nech obrazovku aktivní, případně použij asistovaný přístup. Android: Chrome → nabídka → Přidat na plochu / Nainstalovat aplikaci.
5. Aktualizace: měnit soubory v repozitáři a při každém vydání změnit číslo CACHE v `sw.js`, aby se aktualizoval offline balíček.

## 3. Bezplatná cloudová databáze (Supabase)

Pro běžnou lokální kameru není tato část nutná. Pro vzdálený náhled ano. Založení projektu a uživatelů musí provést vlastník účtu (nejsou součástí tohoto ZIPu). Cena 0 Kč při splnění limitů Free, jejichž podmínky se mohou měnit. Neaktivní Free projekt může být pozastaven; synchronizace potom počká.

1. Otevři https://supabase.com/dashboard, přihlas se a vytvoř nový projekt `chytry-spajz` v evropském regionu a na Free plánu. Heslo databáze neposílej a nevkládej do aplikace.
2. V SQL Editor vytvoř New query, vlož celý obsah `docs/supabase.sql` a potom jednorázově `supabase/pantry-v006.sql` a `supabase/pantry-v009.sql`. Pro již migrovanou domácnost tento krok přeskoč.
3. V Authentication → Users vytvoř dvě e-mailové identity s různými silnými hesly. Pro soukromou domácnost použij administrátorské vytvoření potvrzených účtů. Zakaž veřejné registrace, pokud je nechceš. Zuzce dej její vlastní přihlašovací údaje soukromě.
4. Zkopíruj UUID obou uživatelů ze seznamu Authentication / Users. V SQL Editor spusť (nahraď obě UUID skutečnými hodnotami):

```sql
insert into public.household_members(user_id,role) values
('UUID_MARTIN'::uuid,'owner'),
('UUID_ZUZKA'::uuid,'viewer');
```

5. Z informací o projektu / Connect / API Keys zkopíruj Project URL `https://....supabase.co` a **Publishable key** (případně starší `anon` key). NIKDY `service_role`, `secret` key, heslo databáze, ani token účtu. Aplikace odmítá známé tajné klíče a vyžaduje běžnou HTTPS Supabase URL.

6. V Nastavení můžeš změnit výchozí připojení. Přihlas se účtem správce. Na dalším telefonu použij odkaz pro rodinu a příslušný účet jen pro čtení.

## Testy

Jednotkové testy vyžadují Node.js. Simulace stanice používají Node.js 24, @napi-rs/canvas 0.1.100 a Python s lxml. Spusť z kořene projektu.

```sh
for f in tests/{unit,cloud,vision6,ocr6,codes6}.cjs; do node "$f" || exit 1; done
for f in tests/station/{test,codes,cloud,recovery,guard,offline}.cjs; do node "$f" || exit 1; done
```

Simulace využívají generované obaly a náhrady rozhraní kamery, prohlížeče, OCR a sítě. Nevypovídají o přesnosti na konkrétním telefonu. Pro skutečný test použij dvě podobné potraviny, jednu neznámou, prázdné pozadí a dvě vzdálenosti. Zkus také odpojení internetu a porovnej stav s rodinným náhledem po připojení.

## V007 – automatická fotometrie

Ve stanici otevři Nastavení → Fotometrie a rozpoznávání → Zapnout živý náhled. Náhled lze přepnout na původní snímek, ruční úpravy nebo zvolený automatický profil. Při slabém výsledku systém střídá sedm profilů jasu/kontrastu, včetně robustního roztažení dynamického rozsahu a lokálního kontrastu. Kompaktní přesvětlené oblasti se při porovnání etiket hodnotí jako chybějící informace; samotná maskovaná shoda nesmí automaticky zapisovat zásobu. Hardwarová kompenzace expozice se využívá pouze pokud ji konkrétní prohlížeč/kamera skutečně zpřístupní. Vše běží lokálně. Nezvyšuje se počet snímků ukládaných do cloudu. Test `node tests/photo7.cjs` prověřuje osvětlení, odlesky a záměnu podobného potisku na syntetických etiketách; nejde o měření na fyzickém iPhonu.

## V008 – celý obal, bezpečný zápis a nádoby

Stanice zpracovává celý snímek kamery, zachovává poměr stran fotografií, hledá objekt a porovnává charakteristické obrazové znaky. Původní výřez zůstává jako kompatibilní cesta pro starší reference. Obtížné nebo částečně zakryté obaly vyžadují potvrzení; známý EAN zůstává samostatný důkaz identity. Jedno stisknutí znamená nejvýše jeden zápis. Karta poslední změny přetrvá, zobrazuje stav před/po, rozdíl a stav synchronizace. Změny zásoby se zveřejní až po úspěšné lokální transakci.

U průhledné nádoby nastav plnou kapacitu a vyfoť prázdný/plný stav. Volitelně přidej kalibraci 50 %. V kartě použij Změřit aktuální obsah, případně Použít naměřené množství a Uložit produkt. Na stanici Aktualizovat změří aktuální hladinu, nikoli jeden kus navíc. Stejné nádoby bez rozlišovací etikety je nutné potvrdit ručně. Optický odhad není váha. Staré kalibrace zůstávají kompatibilní; nové ukládají i obraz celého objektu, pokud byl v záběru.


## V009 – stejné nádoby a rodinné reference

Každý druh mouky, cukru apod. založ jako samostatnou kartu typu nádoba. Nádoba se poznává jako objekt, ale obsah vždy vybírá člověk. Stejné nádoby mohou vypadat identicky. Po výběru klepni Vyfotit a změřit; aplikace použije maximálně tři nové snímky a kalibraci vybrané karty. Nespolehlivé měření nevyplní automaticky. Potvrzením se zapíše skutečný zůstatek, nová reference se uloží společně se změnou, pokud je místo (max. 20; při zaplnění se obmění pouze dřívější snímek z tohoto nového režimu). Původní kalibrace se nemění. Rodinný náhled umí prohlížet fotky a kalibraci v Knihovně, cache je vázaná na verzi fotografií. Stanice kontroluje chybějící lokální fotky i při stejné revizi. Test: `node tests/v009.test.js` (simulace).
