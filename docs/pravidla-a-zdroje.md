# Pravidla a jejich zdroje

Ověřeno 26. 11. 2026. Znění předpisů se mění; při novele školského zákona nebo vyhlášek tento seznam projděte znovu.

## Lhůty a pravidla z předpisů

V kódu jsou v `web/core/nastaveni.js` (objekt `PREDPIS`) a v aplikaci se nemění.

| Pravidlo | Hodnota | Zdroj |
|---|---|---|
| Doložení důvodů nepřítomnosti | do 3 kalendářních dnů od jejího začátku; dokládá zletilý žák nebo zákonný zástupce nezletilého | § 67 odst. 1 školského zákona |
| Výzva ředitele při neomluvené nepřítomnosti | po nejméně 5 vyučovacích dnech bez omluvy, jen u žáka, který splnil povinnou školní docházku; výzva je písemná | § 68 odst. 2 |
| Lhůta po výzvě | 10 dnů od doručení; pak se žák posuzuje, jako by vzdělávání zanechal posledním dnem lhůty | § 68 odst. 2 |
| Náhradní termín hodnocení, 1. pololetí | nejpozději do konce června | § 69 odst. 5 |
| Náhradní termín hodnocení, 2. pololetí | nejpozději do konce září následujícího školního roku | § 69 odst. 6 |
| Výchovná opatření na SŠ | napomenutí třídního učitele, důtka třídního učitele, důtka ředitele školy; pravidla jsou ve školním řádu; uložení se prokazatelně oznamuje žákovi a zákonnému zástupci nezletilého žáka; třídní učitel oznámí důtku řediteli | § 10 vyhlášky č. 13/2005 Sb. |
| Podmíněné vyloučení a vyloučení | jen u žáka, který splnil povinnou školní docházku; řízení se zahajuje do 2 měsíců; zkušební lhůta nejdéle 1 rok; rozhoduje ředitel ve správním řízení | § 31 školského zákona |
| Informace rodičům zletilého žáka | rodiče a osoby, které vůči zletilému žákovi plní vyživovací povinnost, mají právo na informace o průběhu a výsledcích vzdělávání | § 21 odst. 3 |
| Vyhodnocení PLPP | nejpozději po 3 měsících od začátku poskytování podpory | § 10 vyhlášky č. 27/2016 Sb. |
| Zpracování IVP | bez zbytečného odkladu, nejpozději do 1 měsíce od doporučení a žádosti | § 3 odst. 5 vyhlášky č. 27/2016 Sb. |
| Vyhodnocení IVP | nejméně jednou ročně, školské poradenské zařízení se školou | § 4 odst. 2 vyhlášky č. 27/2016 Sb. |

Použité zdroje:

- Školský zákon, znění od 1. 9. 2026: https://www.podnikatel.cz/zakony/zakon-o-predskolnim-zakladnim-strednim-vyssim-odbornem-a-jinem-vzdelavani-skolsky-zakon/zneni-20260901/f2874205/
- § 21 a § 31 tamtéž: https://www.podnikatel.cz/zakony/zakon-o-predskolnim-zakladnim-strednim-vyssim-odbornem-a-jinem-vzdelavani-skolsky-zakon/zneni-20260901/f2873724/ a https://www.podnikatel.cz/zakony/zakon-o-predskolnim-zakladnim-strednim-vyssim-odbornem-a-jinem-vzdelavani-skolsky-zakon/zneni-20260901/f2873860/
- Vyhláška č. 13/2005 Sb., výklad ČŠI k výchovným opatřením: https://csicr.cz/html/Z_dotazu/resources/_pdfs_/Z_dotazu__.pdf
- Vyhláška č. 27/2016 Sb.: https://www.edu.cz/wp-content/uploads/2020/08/v-27-2016.pdf a novela č. 248/2019 Sb.: https://www.epravo.cz/top/zakony/sbirka-zakonu/sb/2019/248
- MŠMT k podmíněnému vyloučení: https://msmt.gov.cz/file/7189_1_1

## Pravidla školního řádu

Tyto hodnoty zákon neurčuje. V aplikaci je UKÁZKOVÝ školní řád a každá škola si je přepíše v Nastavení.

| Pravidlo | Ukázková hodnota |
|---|---|
| Limit absence v předmětu, od kterého může vyučující navrhnout hodnocení v náhradním termínu | 25 % odučených hodin |
| Upozornění na blížící se limit | od 80 % limitu |
| Napomenutí třídního učitele | 1 až 2 neomluvené hodiny |
| Důtka třídního učitele | 3 až 8 |
| Důtka ředitele školy | 9 až 16 |
| Projednání s ředitelem, možné podmíněné vyloučení | 17 a více |
| Nejmenší počet známek pro hodnocení | 3 |
| Pásmo, kde agent stupeň nenavrhuje | průměr x,40 až x,60 |
| Hrozí nedostatečná | průměr 4,50 a horší |

## Co agent z pravidel nevyvozuje

- Nerozhoduje o opatření ani o známce. Ukáže, co předpokládá řád, a připraví text.
- Neposuzuje, zda rodič zletilého žáka plní vyživovací povinnost. Kopii rodiči přidává učitel.
- Neposuzuje důvody absence. Stav omluveno, neomluveno nebo čeká přebírá z dat školy.
- Souvislou neomluvenou nepřítomnost počítá jen z celých dnů označených v datech jako neomluvené.
