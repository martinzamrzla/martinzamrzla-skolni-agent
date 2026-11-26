# Nasazení

Od 26. 11. 2026 běží veřejná ukázka v AWS (Frankfurt): https://d2os3egw35uvqg.cloudfront.net

## Veřejná ukázka v AWS

Zásobník CloudFormation `nuharis-skola`, region eu-central-1. Šablona je v `deploy/aws/skolni-agent.yaml`. Smazáním zásobníku zmizí vše najednou, včetně dat na disku.

| Zdroj | K čemu |
|---|---|
| Server EC2 `t4g.micro` s diskem 8 GB | běží na něm Školní agent jako služba `skolni-agent`; databáze v `/var/lib/skolni-agent` |
| Pevná adresa (Elastic IP) | aby se adresa serveru neměnila |
| CloudFront | HTTPS pro návštěvníky; nic neukládá do mezipaměti |
| Brána (security group) | na server se dá dostat jen z CloudFrontu, port 8080 |
| Role serveru | smí jen volat model Claude Sonnet 4.6 v Bedrocku a být spravována přes Systems Manager |

Nastavení ukázky:

- **Ukázkový režim** se smyšlenou školou; přihlašuje se výběrem osoby bez hesla.
- **Každý návštěvník má vlastní kopii školy** (`PISKOVISTE=1`). Kopie žije v paměti serveru, má kód v adrese (`?skola=…`) a po hodině bez použití se smaže. Kdo dostane odkaz s kódem, pracuje ve stejné škole; tak jde ukázat spolupráci na dvou počítačích. Najednou může existovat nejvýš 40 kopií.
- **Předvedení** na adrese `/predvedeni.html`: učitelka a ředitelka vedle sebe na jedné obrazovce.
- **Vlastní data nahrát nejde** (`VEREJNA_UKAZKA=1`).
- **AI je zapnutá**: server volá Bedrock přímo. **Denní strop útraty za AI je 3 USD** dohromady za všechny návštěvníky; nad něj server model nezavolá a návrhy zůstanou ze šablon. Jedna osoba smí AI zavolat nejvýš třicetkrát za hodinu.
- Server, disk, pevná adresa a CloudFront stojí řádově půl dolaru denně nezávisle na používání. Přesné částky ukáže vyúčtování AWS.

Aktualizace na novou verzi z repozitáře (přes Systems Manager, příkaz na serveru):

```
sudo skolni-agent-aktualizuj
```

Co je u ukázky jinak, než musí být u skutečné školy:

- Mezi CloudFrontem a serverem jde provoz nešifrovaně (HTTP). Pro smyšlená data to stačí; se skutečnými daty musí být šifrovaný i tento úsek (vlastní doména a certifikát na serveru, nebo soukromé propojení).
- Kdokoli si může založit kopii školy a přihlásit se v ní jako kdokoli. Skutečná škola poběží v režimu `skola` s hesly a ve vlastní instalaci.
- Disk se nezálohuje.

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
| `AI_MODEL` | ID modelu nebo inferenčního profilu v Amazon Bedrock; server ho volá přímo (potřebuje balíček z `npm install`) |
| `AI_STROP_USD` | denní strop útraty za AI v USD, výchozí 1 |
| `AI_ADRESA`, `AI_ZDROJ` | místo `AI_MODEL`: samostatná služba z adresáře `service/` |
| `VEREJNA_UKAZKA` | `1` = do ukázky nejde nahrát vlastní data |
| `PISKOVISTE` | `1` = každý návštěvník ukázky dostane vlastní kopii školy v paměti |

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

- Vlastní doména a šifrování až na server (viz výše).
- Zálohování souboru databáze a zkouška obnovy.
- Omezení počtu přihlašovacích pokusů podle adresy (dnes jen podle účtu).
- Nezávislá bezpečnostní prověrka. Kód jsem testoval, ale neprověřoval ho nikdo další.
- Smluvní a organizační věci z `docs/ochrana-dat.md`.

## Skutečná škola

Stejná šablona, jiné nastavení: `REZIM=skola`, bez `VEREJNA_UKAZKA` a `PISKOVISTE`, vlastní doména s certifikátem a zálohy disku. Každá škola dostane vlastní zásobník, tedy vlastní server i databázi. Šablona to zatím jako volbu nenabízí; je potřeba ji o tyto věci rozšířit.
