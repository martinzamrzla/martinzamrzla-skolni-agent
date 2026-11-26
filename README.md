# Nuharis Školní agent

Administrativní agent pro učitele, zástupce a ředitele střední školy. Projde docházku, známky a termíny, vybere, co potřebuje zásah člověka, a připraví k tomu návrh textu. Člověk návrh upraví a schválí. Nic neodchází samo.

Verze 0.1 je kostra: čtyři moduly, tři role, ukázková data smyšleného gymnázia. Běží celá v prohlížeči. Služba pro formulace od AI je napsaná a otestovaná nanečisto, v AWS zatím nasazená není.

## Spuštění

Potřebujete Node.js 20 nebo novější. Žádné balíčky se neinstalují.

```
npm start            # aplikace na http://localhost:8080
npm test             # 37 testů pravidel, dat a služby
npm run data         # znovu vytvoří ukázková data
```

Průchod aplikací v prohlížeči (potřebuje Python s Playwrightem a Chrome):

```
node tools/server.mjs 8123 --zkusebni-ai &
python3 tools/prochazka.py http://localhost:8123 /tmp/snimky
```

## Co agent dělá

| Modul | Co hlídá | Co připraví |
|---|---|---|
| Absence a opatření | neomluvené hodiny, podíl absence v předmětech, omluvenky po lhůtě, souvislou neomluvenou nepřítomnost | zprávu o docházce, oznámení opatření, výzvu ředitele podle § 68 odst. 2 |
| Hodnocení | vážený průměr, žáky na hraně mezi stupni, málo známek, hrozící nedostatečnou | podklad ke klasifikační poradě, informaci o prospěchu |
| Zprávy a zápisy | komu smí zpráva jít (zletilý žák, zákonný zástupce) | pozvánku, zápis z jednání, zápis z porady s úkoly |
| Plány a podpora | termíny vyhodnocení IVP a PLPP | pracovní návrh IVP a PLPP, tematický plán rozložený do týdnů |

Role: učitel vidí svou třídu a své předměty, zástupce a ředitel celou školu. Opatření, která ukládá ředitel, smí schválit jen ředitel.

## Zásady

1. **Agent navrhuje, člověk schvaluje.** Každý návrh projde frontou Ke schválení. Kdo co založil, upravil a schválil, je v Záznamu. Texty zpráv se do záznamu neukládají.
2. **Čísla počítá kód, ne model.** Docházku, průměry, lhůty a adresáty určuje `web/core`. Jazykový model smí jen vylepšit formulaci hotového textu.
3. **Jména do modelu neodcházejí.** Text jde do služby se značkami `[ZAK]`, `[TRIDA]`, `[UCITEL]`; skutečné údaje dosadí až prohlížeč. Odpověď modelu prochází kontrolou (`web/core/kontrola.js`): nové číslo, chybějící značka nebo jméno znamená, že zůstane původní text.
4. **Pravidla školy jsou nastavení, ne kód.** Limit absence a pásma opatření jsou v Nastavení. Lhůty ze zákona se v aplikaci nemění; jejich zdroje jsou v `docs/pravidla-a-zdroje.md`.

## Struktura

```
web/            aplikace (bez sestavování, čisté moduly prohlížeče)
  core/         pravidla a výpočty; stejný kód používají testy
  data/         ukázková data zabalená pro prohlížeč
service/        služba pro AWS Lambda: zadání pro model, strop útraty
data/ukazka/    ukázková data jako CSV (formát viz docs/format-dat.md)
tools/          generátor dat, místní server, průchod v prohlížeči
test/           testy
docs/           zdroje pravidel, formát dat, ochrana dat
```

## Co verze 0.1 neumí

- **Přihlášení.** Role se přepínají tlačítkem. Před prací se skutečnými daty musí přibýt přihlášení a oprávnění na serveru.
- **Napojení na Bakaláře.** Data se nahrávají jako CSV ve vlastním formátu. Převod ze sestav Bakalářů se doladí na skutečném exportu.
- **Uložení na serveru.** Návrhy a záznam žijí v prohlížeči jednoho uživatele. Třídní a ředitel tak zatím nesdílejí frontu mezi počítači.
- **Nasazená AI.** Tlačítko Vylepšit formulaci je vypnuté, dokud se v Nastavení nevyplní adresa služby.
- **Ukázkový školní řád.** Limit 25 % a pásma opatření jsou příklad. Každá škola má vlastní.

Návrhy textů nejsou právní rada. Právní lhůty jsou ověřené proti předpisům ke dni 26. 11. 2026; po novele je nutné je zkontrolovat.

Všechna jména v ukázkových datech jsou vymyšlená.
