# Formát dat

Aplikace čte soubory CSV se středníkem jako oddělovačem a kódováním UTF-8. Vzor je ve složce `data/ukazka/`. Data nahrává vedení školy v Nastavení (poprvé správce příkazem `tools/ucty.mjs nahraj`); uloží se na serveru a platí pro všechny přihlášené.

Formát je vlastní. Sestavy z Bakalářů se na něj zatím převádějí ručně; převodník vznikne nad skutečným exportem školy.

| Soubor | Sloupce | Poznámka |
|---|---|---|
| `zaci.csv` | `kod; prijmeni; jmeno; pohlavi; trida; narozen; zastupce; email_zastupce; email_zaka; plni_psd` | `pohlavi` M nebo Ž; `narozen` RRRR-MM-DD; `plni_psd` A, pokud žák ještě plní povinnou školní docházku |
| `ucitele.csv` | `kod; jmeno; funkce` | `funkce` prázdná, `zastupce` nebo `reditel` |
| `tridy.csv` | `trida; tridni` | `tridni` je kód učitele |
| `uvazky.csv` | `trida; predmet; ucitel; hodin_tydne; oduceno` | `oduceno` = hodiny odučené od začátku pololetí |
| `absence.csv` | `zak; datum; predmet; hodin; stav; cely_den` | `stav` O omluveno, N neomluveno, C čeká na omluvenku; `cely_den` A, pokud žák chyběl celý den |
| `znamky.csv` | `zak; predmet; datum; znamka; vaha; tema` | `znamka` 1 až 5 |
| `opatreni.csv` (nepovinný) | `zak; datum; druh` | `druh`: `napomenuti_tu`, `dutka_tu`, `dutka_rs`, `jednani_vylouceni`, `vyzva_68` |
| `podpora.csv` (nepovinný) | `zak; druh; stupen; stav; od; posledni_vyhodnoceni; doporuceni_doruceno; duvod; opatreni` | `druh` IVP nebo PLPP; `stav` `platny` nebo `ceka_na_zpracovani` |

Školní kalendář (pololetí, svátky, prázdniny) je v `web/core/nastaveni.js`.
