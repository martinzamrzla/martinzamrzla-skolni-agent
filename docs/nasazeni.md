# Nasazení

Stav k verzi 0.2: server běží a je otestovaný místně. Nikde na internetu zatím nasazený není.

## Co server potřebuje

- Node.js 22.13 nebo novější. Žádné další balíčky.
- **Jednu běžící kopii** na školu. Stav drží v paměti jednoho procesu.
- **Trvalý disk** pro soubor databáze (`DATA`). Zálohovat stačí tento jeden soubor.
- **HTTPS** před serverem (proxy nebo služba poskytovatele) a `BEZPECNE_COOKIE=1`.
- Proxy nesmí zadržovat odpovědi proudu událostí (`/api/udalosti`); jinak změny nedorazí hned.

## Proměnné prostředí

| Proměnná | Význam |
|---|---|
| `PORT` | port, výchozí 8080 |
| `REZIM` | `ukazka` (výchozí; smyšlená data, přihlášení bez hesla) nebo `skola` (účty s hesly) |
| `DATA` | soubor databáze; výchozí `data/skola.sqlite`, v ukázce `data/ukazka.sqlite` |
| `BEZPECNE_COOKIE` | `1`, když server běží za HTTPS |
| `AI_ADRESA` | adresa služby pro formulace od AI; bez ní se píše ze šablon |
| `AI_ZDROJ` | hodnota hlavičky Origin, kterou služba AI očekává |

**Ukázkový režim nikdy nenasazujte se skutečnými daty:** přihlásit se v něm může kdokoli jako kdokoli.

## První spuštění v ostrém režimu

```
export REZIM=skola DATA=/var/lib/skolni-agent/skola.sqlite BEZPECNE_COOKIE=1
node tools/ucty.mjs nahraj /cesta/ke/slozce/s/csv     # první data školy
node tools/ucty.mjs zaloz-vse                          # účet pro každého učitele
npm start
```

`zaloz-vse` zapíše první hesla do souboru `ucty-prvni-hesla.csv`, čitelného jen pro vlastníka. Po rozdání ho smažte. Každý si heslo při prvním přihlášení musí změnit; do té doby se k datům nedostane. Zapomenuté heslo: `node tools/ucty.mjs reset <login>`.

Další nahrání dat už dělá vedení v aplikaci (Nastavení).

## Zabezpečení, které je hotové

- Hesla uložená jako otisk (scrypt se solí), relace jako otisk náhodného klíče.
- Po pěti špatných pokusech se účet na 15 minut zamkne.
- Cookie relace je `HttpOnly` a `SameSite=Strict`; zápisy navíc vyžadují vlastní hlavičku.
- Hlavičky proti vložení do cizí stránky a proti načítání cizích skriptů.
- Výřez dat podle role a všechna oprávnění hlídá server.

## Co před ostrým provozem chybí

- Rozhodnutí, kde poběží (viz níže), doména a HTTPS.
- Zálohování souboru databáze a zkouška obnovy.
- Omezení počtu přihlašovacích pokusů podle adresy (dnes jen podle účtu).
- Nezávislá bezpečnostní prověrka. Kód jsem testoval, ale neprověřoval ho nikdo další.
- Smluvní a organizační věci z `docs/ochrana-dat.md`.

## Kde to může běžet v AWS

Dvě rozumné cesty; žádná zatím není připravená jako šablona:

1. **Jeden malý virtuální server** (Lightsail nebo EC2 ve Frankfurtu) s diskem a HTTPS proxy. Nejblíž tomu, jak je server napsaný: soubor databáze leží na disku. Řádově jednotky USD měsíčně; je potřeba se starat o aktualizace systému.
2. **Spravovaná služba pro kontejnery** bez vlastního serveru. Nemá trvalý disk, takže by úložiště muselo přejít ze souboru do spravované databáze. Víc práce předem, méně údržby potom.

Ceny je potřeba ověřit v ceníku AWS v den rozhodnutí.
