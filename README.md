# Nuharis Školní agent

Administrativní agent pro učitele, zástupce a ředitele střední školy. Projde docházku, známky a termíny, vybere, co potřebuje zásah člověka, a připraví k tomu návrh textu. Člověk návrh upraví a schválí. Nic neodchází samo.

Veřejná ukázka: https://d2os3egw35uvqg.cloudfront.net (smyšlená škola; každý návštěvník dostane vlastní kopii). Předvedení s učitelkou a ředitelkou vedle sebe: https://d2os3egw35uvqg.cloudfront.net/predvedeni.html

Verze 0.2 je sdílený program pro celou školu: každý se přihlásí pod sebou, všichni pracují nad stejnými daty a změna jednoho je u ostatních vidět hned, bez obnovení stránky.

## Spuštění

Potřebujete Node.js 22.13 nebo novější. Bez AI se žádné balíčky neinstalují; pro AI přes Amazon Bedrock stačí `npm install`.

```
npm start            # ukázkový režim na http://localhost:8080
npm test             # 59 testů: pravidla, server, oprávnění, souběh, účty, strop AI, veřejná ukázka
npm run zatez        # 50 učitelů, 2 zástupci a ředitelka naráz
```

V ukázkovém režimu běží smyšlené gymnázium a přihlašuje se výběrem osoby bez hesla. Otevřete aplikaci ve dvou kartách, v jedné jako učitelka a ve druhé jako ředitelka: návrh, který učitelka připraví, ředitelce hned naskočí ke schválení. Obě vedle sebe na jedné obrazovce ukáže `/predvedeni.html`.

Ostrý režim s hesly a nasazení popisuje `docs/nasazeni.md`.

## Co agent dělá

| Modul | Co hlídá | Co připraví |
|---|---|---|
| Absence a opatření | neomluvené hodiny, podíl absence v předmětech, omluvenky po lhůtě, souvislou neomluvenou nepřítomnost | zprávu o docházce, oznámení opatření, výzvu ředitele podle § 68 odst. 2 |
| Hodnocení | vážený průměr, žáky na hraně mezi stupni, málo známek, hrozící nedostatečnou | podklad ke klasifikační poradě, informaci o prospěchu |
| Zprávy a zápisy | komu smí zpráva jít (zletilý žák, zákonný zástupce) | pozvánku, zápis z jednání, zápis z porady s úkoly |
| Plány a podpora | termíny vyhodnocení IVP a PLPP | pracovní návrh IVP a PLPP, tematický plán rozložený do týdnů |

## Jak spolu lidé pracují

- **Jeden společný stav.** Data školy, školní řád, návrhy i záznam jsou na serveru. Učitelka návrh připraví, ředitelka ho ve stejnou chvíli vidí ve svém seznamu Ke schválení a dostane oznámení. Po schválení se to učitelka dozví stejně rychle.
- **Každý vidí jen své.** Vedení celou školu. Třídní učitel celou docházku a známky své třídy. Vyučující v cizí třídě jen svůj předmět. Kontakty na rodiče do prohlížeče neodcházejí vůbec. Výřez dat chystá server.
- **O oprávnění rozhoduje server.** Návrh sestavuje server z úplných dat, takže podpis, adresáty ani to, kdo návrh schvaluje, prohlížeč neurčí. Opatření ředitele schválí jen ředitel.
- **Souběžná práce se nepřepisuje.** Každý návrh má číslo verze. Když dva upraví tentýž návrh, druhá úprava se odmítne a dotyčný uvidí aktuální podobu. Dva stejné návrhy pro jednoho žáka nevzniknou a návrh nejde schválit dvakrát.
- **Rozepsaný text vydrží.** Když během psaní dorazí změna od kolegy, obrazovka se obnoví a kurzor zůstane, kde byl.
- **Odeslané opatření se zapíše k žákovi.** Úkol tím zmizí všem a příště agent navrhne až další stupeň.

## Zásady

1. **Agent navrhuje, člověk schvaluje.** Kdo co založil, upravil, schválil a odeslal, je v Záznamu. Texty zpráv se do záznamu neukládají.
2. **Čísla počítá kód, ne model.** Docházku, průměry, lhůty a adresáty určuje `web/core`. Jazykový model smí jen vylepšit formulaci hotového textu.
3. **Jména do modelu neodcházejí.** Server pošle do služby text se značkami `[ZAK]`, `[TRIDA]`, `[UCITEL]` a odpověď zkontroluje: nové číslo, chybějící značka nebo jméno znamená, že zůstane původní text.
4. **Pravidla školy jsou nastavení, ne kód.** Limit absence a pásma opatření mění vedení v Nastavení a změna platí hned pro všechny. Lhůty ze zákona se v aplikaci nemění; jejich zdroje jsou v `docs/pravidla-a-zdroje.md`.

## Struktura

```
server/         HTTP server, účty, společný stav školy, úložiště (SQLite z Node.js), volání AI
deploy/aws/     šablona CloudFormation: server s diskem za CloudFrontem
web/            aplikace v prohlížeči (bez sestavování)
  core/         pravidla a výpočty; stejný kód běží na serveru i v prohlížeči
service/        zadání pro model; samostatná služba pro AWS Lambda jako druhá cesta k AI
data/ukazka/    ukázková data jako CSV (formát viz docs/format-dat.md)
tools/          účty, generátor dat, zátěžová zkouška, průchod v prohlížeči
test/           testy
docs/           nasazení, zdroje pravidel, formát dat, ochrana dat
```

## Ověřeno

- 59 testů včetně oprávnění, souběžných úprav, trvalosti po restartu, přihlašování, denního stropu AI a oddělení návštěvníků ukázky.
- Zátěžová zkouška: 53 lidí přihlášených současně nad školou s 560 žáky; 50 návrhů založených ve stejnou chvíli, 150 úprav a souběžné schvalování bez jediné chyby a bez dvojího schválení. Čísla vypíše `npm run zatez`.
- Průchod v prohlížeči (předvedení ve dvou panelech, pak učitelka, ředitelka a zástupce ve třech oknech), 73 kontrol: `tools/prochazka.py`.

## Co verze 0.2 neumí

- **Běžet ve více kopiích.** Server drží stav v paměti jednoho procesu. Pro jednu školu to bohatě stačí; pro víc kopií za rozdělovačem zátěže by bylo potřeba sdílené úložiště a rozesílání událostí mezi kopiemi.
- **Více škol v jedné instalaci.** Jedna běžící instalace je jedna škola.
- **Napojení na Bakaláře.** Data se nahrávají jako CSV ve vlastním formátu.
- **Správu účtů v aplikaci.** Účty zakládá správce příkazem `tools/ucty.mjs`; v aplikaci si uživatel jen mění heslo.

Návrhy textů nejsou právní rada. Právní lhůty jsou ověřené proti předpisům ke dni 26. 11. 2026; po novele je nutné je zkontrolovat.

Všechna jména v ukázkových datech jsou vymyšlená.
