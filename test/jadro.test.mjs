import test from 'node:test';
import assert from 'node:assert/strict';

import { plusMesice, vek, vyucovaciDny, vyucovaciTydny, rozdilDnu } from '../web/core/datum.js';
import { ctiCsv } from '../web/core/csv.js';
import { navrhOpatreni, souhrnAbsence, souvislaNeomluvena } from '../web/core/absence.js';
import { klasifikaceZaka, navrhStupne, vazenyPrumer } from '../web/core/hodnoceni.js';
import { terminPodpory } from '../web/core/podpora.js';
import { ctiTemata, rozvrhniTemata } from '../web/core/plan.js';
import { adresati } from '../web/core/adresat.js';
import { dosadZnacky, zakryjJmena } from '../web/core/pseudonym.js';
import { zkontrolujNavrh } from '../web/core/kontrola.js';
import { oznacOdeslano, prazdnaFronta, schvalNavrh, upravNavrh, zalozNavrh, zahodNavrh } from '../web/core/fronta.js';
import { VYCHOZI_NASTAVENI as N } from '../web/core/nastaveni.js';

const DNES = '2026-11-26';
const zak = (o = {}) => ({ kod: 'Z1', jmeno: 'Marek', prijmeni: 'Novák', pohlavi: 'M', trida: '2.B', narozen: '2010-03-01', zastupce: 'Jana Nováková', emailZastupce: 'r@x.example', emailZaka: 'z@x.example', ...o });
const data = (o = {}) => ({
  zaci: [zak()],
  tridy: [{ trida: '2.B', tridni: 'U1' }],
  uvazky: [{ trida: '2.B', predmet: 'Fyzika', ucitel: 'U2', hodinTydne: 2, oduceno: 20 }],
  absence: [],
  znamky: [],
  opatreni: [],
  podpora: [],
  ...o,
});
const abs = (datum, hodin, stav, celyDen = false, predmet = 'Fyzika') => ({ zak: 'Z1', datum, predmet, hodin, stav, celyDen });

test('datum: měsíce se přičítají s ohledem na konec měsíce', () => {
  assert.equal(plusMesice('2026-01-31', 1), '2026-02-28');
  assert.equal(plusMesice('2025-11-03', 12), '2026-11-03');
  assert.equal(plusMesice('2026-11-06', 1), '2026-12-06');
});

test('datum: věk se počítá podle narozenin, ne podle roku', () => {
  assert.equal(vek('2008-11-26', '2026-11-26'), 18);
  assert.equal(vek('2008-11-27', '2026-11-26'), 17);
});

test('datum: víkendy, svátky a prázdniny nejsou vyučovací dny', () => {
  const dny = vyucovaciDny('2026-10-26', '2026-11-02', N.kalendar);
  assert.deepEqual(dny, ['2026-10-26', '2026-10-27', '2026-11-02']);
  const tydny = vyucovaciTydny('2026-10-26', '2026-11-06', N.kalendar);
  assert.deepEqual(tydny.map((t) => t.dnu), [2, 5]);
});

test('csv: středník, uvozovky a středník uvnitř pole', () => {
  const r = ctiCsv('a;b\n1;"x; y"\n2;"řekl ""ano"""\n');
  assert.deepEqual(r, [{ a: '1', b: 'x; y' }, { a: '2', b: 'řekl "ano"' }]);
});

test('absence: podíl v předmětu a stav vůči limitu 25 %', () => {
  const d = data({ absence: [abs('2026-10-05', 4, 'O'), abs('2026-10-12', 1, 'O')] });
  const s = souhrnAbsence(d.zaci[0], d, N, DNES);
  assert.equal(s.predmety[0].procent, 25);
  assert.equal(s.predmety[0].stav, 'prekroceno');
  const d2 = data({ absence: [abs('2026-10-05', 4, 'O')] });
  const s2 = souhrnAbsence(d2.zaci[0], d2, N, DNES);
  assert.equal(s2.predmety[0].stav, 'blizi_se');
  assert.equal(s2.predmety[0].rezerva, 1);
});

test('absence: čekající omluvenka je po lhůtě až čtvrtý den', () => {
  const d = data({ absence: [abs('2026-11-23', 2, 'C'), abs('2026-11-22', 3, 'C')] });
  const s = souhrnAbsence(d.zaci[0], d, N, DNES);
  assert.equal(s.cekajici, 5);
  assert.equal(s.cekajiciPoLhute, 3);
});

test('absence: záznamy po dnešku se nepočítají', () => {
  const d = data({ absence: [abs('2026-11-27', 4, 'N')] });
  assert.equal(souhrnAbsence(d.zaci[0], d, N, DNES).neomluvene, 0);
});

test('absence: souvislá neomluvená řada přeskočí víkend i svátek', () => {
  // 13. 11. pátek, 16. 11. pondělí, 17. 11. svátek, 18.–20. 11. středa až pátek
  const dny = ['2026-11-13', '2026-11-16', '2026-11-18', '2026-11-19', '2026-11-20'];
  const d = data({ absence: dny.map((x) => abs(x, 4, 'N', true)) });
  const r = souvislaNeomluvena(d.zaci[0], d, N, DNES);
  assert.equal(r.dnu, 5);
  assert.equal(r.od, '2026-11-13');
  const s = souhrnAbsence(d.zaci[0], d, N, DNES);
  assert.equal(s.vyzva68, true);
});

test('absence: omluvený den řadu přeruší a čtyři dny výzvu nespustí', () => {
  const d = data({
    absence: [abs('2026-11-18', 4, 'N', true), abs('2026-11-19', 4, 'N', true), abs('2026-11-20', 4, 'O', true), abs('2026-11-23', 4, 'N', true), abs('2026-11-24', 4, 'N', true)],
  });
  const s = souhrnAbsence(d.zaci[0], d, N, DNES);
  assert.equal(s.souvisla.dnu, 2);
  assert.equal(s.vyzva68, false);
});

test('absence: výzva podle § 68 se netýká žáka, který plní povinnou docházku', () => {
  const dny = ['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24'];
  const d = data({ zaci: [zak({ plniPovinnouDochazku: true })], absence: dny.map((x) => abs(x, 4, 'N', true)) });
  assert.equal(souhrnAbsence(d.zaci[0], d, N, DNES).vyzva68, false);
});

test('opatření: pásma školního řádu a už uložené opatření', () => {
  const rad = N.skolniRad;
  assert.equal(navrhOpatreni(0, [], rad), null);
  assert.equal(navrhOpatreni(2, [], rad).druh, 'napomenuti_tu');
  assert.equal(navrhOpatreni(3, [], rad).druh, 'dutka_tu');
  assert.equal(navrhOpatreni(8, [], rad).druh, 'dutka_tu');
  assert.equal(navrhOpatreni(9, [], rad).druh, 'dutka_rs');
  assert.equal(navrhOpatreni(17, [], rad).druh, 'jednani_vylouceni');
  assert.equal(navrhOpatreni(2, [{ druh: 'napomenuti_tu' }], rad), null);
  assert.equal(navrhOpatreni(4, [{ druh: 'napomenuti_tu' }], rad).druh, 'dutka_tu');
  assert.equal(navrhOpatreni(9, [], rad).uklada, 'reditel');
});

test('hodnocení: vážený průměr a hrana mezi stupni', () => {
  const p = vazenyPrumer([{ znamka: 2, vaha: 2 }, { znamka: 3, vaha: 2 }, { znamka: 2, vaha: 1 }, { znamka: 3, vaha: 1 }]);
  assert.equal(p, 2.5);
  const rad = N.skolniRad;
  assert.deepEqual(navrhStupne(2.5, rad).moznosti, [2, 3]);
  assert.equal(navrhStupne(2.5, rad).naHrane, true);
  assert.equal(navrhStupne(2.39, rad).stupen, 2);
  assert.equal(navrhStupne(2.4, rad).naHrane, true);
  assert.equal(navrhStupne(2.6, rad).naHrane, true);
  assert.equal(navrhStupne(2.61, rad).stupen, 3);
  assert.equal(navrhStupne(5, rad).stupen, 5);
  assert.equal(navrhStupne(null, rad).stupen, null);
});

test('hodnocení: málo známek nebo absence přes limit znamená, že nelze hodnotit', () => {
  const zn = (znamka) => ({ zak: 'Z1', predmet: 'Fyzika', datum: '2026-10-01', znamka, vaha: 1 });
  const d = data({ znamky: [zn(1), zn(2)] });
  assert.equal(klasifikaceZaka(d.zaci[0], 'Fyzika', d, N, { stav: 'v_poradku' }, DNES).stav, 'nelze_hodnotit');
  const d2 = data({ znamky: [zn(1), zn(1), zn(1)] });
  assert.equal(klasifikaceZaka(d2.zaci[0], 'Fyzika', d2, N, { stav: 'v_poradku' }, DNES).stav, 'jasne');
  assert.equal(klasifikaceZaka(d2.zaci[0], 'Fyzika', d2, N, { stav: 'prekroceno' }, DNES).stav, 'nelze_hodnotit');
  const d3 = data({ znamky: [zn(5), zn(5), zn(4)] });
  assert.equal(klasifikaceZaka(d3.zaci[0], 'Fyzika', d3, N, null, DNES).hroziNedostatecna, true);
});

test('podpora: lhůty PLPP 3 měsíce, IVP 12 měsíců, zpracování IVP 1 měsíc', () => {
  const plpp = terminPodpory({ druh: 'PLPP', stav: 'platny', od: '2026-09-14', posledniVyhodnoceni: '' }, N, DNES);
  assert.equal(plpp.termin, '2026-12-14');
  assert.equal(plpp.stavTerminu, 'blizi_se');
  const ivp = terminPodpory({ druh: 'IVP', stav: 'platny', od: '2025-11-03', posledniVyhodnoceni: '' }, N, DNES);
  assert.equal(ivp.termin, '2026-11-03');
  assert.equal(ivp.stavTerminu, 'po_terminu');
  assert.equal(ivp.zbyva, -23);
  const vyhodnoceny = terminPodpory({ druh: 'IVP', stav: 'platny', od: '2025-11-03', posledniVyhodnoceni: '2026-10-20' }, N, DNES);
  assert.equal(vyhodnoceny.termin, '2027-10-20');
  assert.equal(vyhodnoceny.stavTerminu, 'v_terminu');
  const novy = terminPodpory({ druh: 'IVP', stav: 'ceka_na_zpracovani', doporuceniDoruceno: '2026-11-06' }, N, DNES);
  assert.equal(novy.termin, '2026-12-06');
  assert.equal(rozdilDnu(DNES, novy.termin), 10);
});

test('plán: hodiny se rozdělí do týdnů a součet sedí', () => {
  const temata = ctiTemata('Kinematika; 6\nDynamika; 5\n\nPráce a energie; 4');
  assert.equal(temata.length, 3);
  const r = rozvrhniTemata(temata, 2, '2026-09-01', '2026-11-27', N.kalendar);
  const rozvrzeno = r.tydny.flatMap((t) => t.temata).reduce((s, t) => s + t.hodin, 0);
  assert.equal(rozvrzeno, 15);
  assert.equal(r.potreba, 15);
  assert.equal(r.rozdil, r.kDispozici - 15);
  assert.equal(r.nezarazeno.length, 0);
  assert.equal(r.tydny[0].temata[0].nazev, 'Kinematika');
});

test('plán: témata, která se nevejdou, se ohlásí', () => {
  const r = rozvrhniTemata([{ nazev: 'Vše', hodin: 100 }], 2, '2026-09-01', '2026-09-30', N.kalendar);
  assert.ok(r.rozdil < 0);
  assert.equal(r.nezarazeno[0].hodin, 100 - r.kDispozici);
  assert.throws(() => rozvrhniTemata([{ nazev: 'Bez hodin', hodin: NaN }], 2, '2026-09-01', '2026-09-30', N.kalendar));
});

test('adresát: nezletilý žák – zpráva jde zákonnému zástupci', () => {
  const a = adresati(zak(), 'absence_upozorneni', DNES);
  assert.equal(a.zletily, false);
  assert.deepEqual(a.komu.map((k) => k.role), ['zákonný zástupce']);
  assert.deepEqual(adresati(zak(), 'opatreni', DNES).komu.map((k) => k.role), ['žák', 'zákonný zástupce']);
});

test('adresát: zletilý žák – zpráva jde jemu, rodič jen na výběr u informací o vzdělávání', () => {
  const z = zak({ narozen: '2008-05-01' });
  const a = adresati(z, 'absence_upozorneni', DNES);
  assert.equal(a.zletily, true);
  assert.deepEqual(a.komu.map((k) => k.role), ['žák']);
  assert.equal(a.kopieNaVyber.length, 1);
  const o = adresati(z, 'opatreni', DNES);
  assert.deepEqual(o.komu.map((k) => k.role), ['žák']);
  assert.equal(o.kopieNaVyber.length, 0);
});

test('pseudonym: jména se zakryjí i ve skloňovaných tvarech', () => {
  const jmena = ['Marek', 'Novák', 'Jana Nováková'];
  const r = zakryjJmena('Mluvil jsem s Markem Novákem a s paní Novákovou o Markovi. Jana souhlasí.', jmena);
  assert.equal(r.text, 'Mluvil jsem s [JMENO] [JMENO] a s paní [JMENO] o [JMENO]. [JMENO] souhlasí.');
  assert.equal(zakryjJmena('Nový plán na listopad.', jmena).nalezeno.length, 0);
  assert.equal(zakryjJmena('Pokud žák nenastoupí, napíšu paní Žákové.', ['Žák']).text, 'Pokud žák nenastoupí, napíšu paní [JMENO].');
});

test('pseudonym: značky se dosadí až nakonec', () => {
  assert.equal(dosadZnacky('[ZAK], třída [TRIDA] [NEZNAMA]', { ZAK: 'Marek Novák', TRIDA: '2.B' }), 'Marek Novák, třída 2.B [NEZNAMA]');
});

test('kontrola: nové číslo, chybějící značka, jméno a zakázané téma neprojdou', () => {
  const sablona = 'Týká se: [ZAK], třída [TRIDA]. Neomluveno 4 h k 26. 11. 2026.\n\n[UCITEL]';
  assert.equal(zkontrolujNavrh('Píšu k docházce: [ZAK] ([TRIDA]). K 26. 11. 2026 jsou neomluvené 4 h.\n\n[UCITEL]', sablona).ok, true);
  assert.equal(zkontrolujNavrh('[ZAK], [TRIDA]: neomluveno 6 h k 26. 11. 2026. [UCITEL]', sablona).ok, false);
  assert.equal(zkontrolujNavrh('[ZAK]: neomluveno 4 h k 26. 11. 2026. [UCITEL]', sablona).ok, false);
  assert.equal(zkontrolujNavrh('[ZAK], [TRIDA]: 4 h k 26. 11. 2026, hrozí vyloučení. [UCITEL]', sablona).ok, false);
  assert.equal(zkontrolujNavrh('[ZAK], [TRIDA]: Marek má 4 h k 26. 11. 2026. [UCITEL]', sablona, ['Marek']).ok, false);
  assert.equal(zkontrolujNavrh('', sablona).ok, false);
});

test('fronta: schválit smí jen oprávněná role a vše se zapisuje', () => {
  const f = prazdnaFronta();
  const tridni = { kod: 'U1', jmeno: 'Třídní', role: 'ucitel', tridy: ['2.B'] };
  const jiny = { kod: 'U2', jmeno: 'Jiný', role: 'ucitel', tridy: ['1.A'] };
  const reditel = { kod: 'U9', jmeno: 'Ředitel', role: 'reditel', tridy: [] };
  const zastupce = { kod: 'U8', jmeno: 'Zástupce', role: 'zastupce', tridy: [] };

  const a = zalozNavrh(f, { druh: 'absence_upozorneni', trida: '2.B', zak: 'Z1', schvaluje: 'tridni', text: 'x' }, tridni, 't1');
  assert.throws(() => schvalNavrh(f, a.id, jiny, 't2'), /třídní učitel/);
  assert.equal(schvalNavrh(f, a.id, tridni, 't3').stav, 'schvaleno');
  assert.throws(() => upravNavrh(f, a.id, { text: 'y' }, tridni, 't4'));
  assert.equal(oznacOdeslano(f, a.id, tridni, 't5').stav, 'odeslano');
  assert.throws(() => zahodNavrh(f, a.id, tridni, 't6'));

  const b = zalozNavrh(f, { druh: 'vyzva_68', trida: '2.B', zak: 'Z1', schvaluje: 'reditel', text: 'x' }, tridni, 't7');
  assert.throws(() => schvalNavrh(f, b.id, tridni, 't8'), /ředitel/);
  assert.throws(() => schvalNavrh(f, b.id, zastupce, 't8'), /ředitel/);
  assert.throws(() => oznacOdeslano(f, b.id, tridni, 't8'));
  assert.equal(schvalNavrh(f, b.id, reditel, 't9').schvalil, 'Ředitel');

  assert.deepEqual(f.zaznam.map((z) => z.akce).reverse(), ['založil návrh', 'schválil', 'označil jako odeslané', 'založil návrh', 'schválil']);
  assert.ok(f.zaznam.every((z) => !('text' in z)));
});
