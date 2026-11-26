// Ukázková data musí obsahovat situace, na kterých se agent předvádí,
// a šablony z nich musí dát text, který projde vlastní kontrolou.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { UKAZKA } from '../web/data/ukazka.js';
import { nactiData } from '../web/core/csv.js';
import { VYCHOZI_NASTAVENI as N, dnesniDatum } from '../web/core/nastaveni.js';
import { sestavUkoly, spocitejVse, ukolyPro } from '../web/core/ukoly.js';
import { informaceOProspechu, oznameniOpatreni, upozorneniNaAbsenci, vyzvaPodle68 } from '../web/core/zpravy.js';
import { dosadZnacky, jmenaOsob, obsahujeJmeno, znackyVTextu } from '../web/core/pseudonym.js';
import { zkontrolujNavrh } from '../web/core/kontrola.js';

const data = nactiData(UKAZKA);
const dnes = dnesniDatum(N);
const vypocet = spocitejVse(data, N, dnes);
const ukoly = sestavUkoly(data, N, dnes, vypocet);
const kontext = { dnes, rad: N.skolniRad, podpis: 'Mgr. Jana Horáková', skola: N.skola.nazev };
const jmena = jmenaOsob(data.zaci);

test('soubory na disku jsou stejné jako data zabalená pro prohlížeč', () => {
  for (const [nazev, text] of Object.entries(UKAZKA)) {
    assert.equal(readFileSync(new URL(`../data/ukazka/${nazev}.csv`, import.meta.url), 'utf8'), text, nazev);
  }
});

test('data jsou úplná a odkazy sedí', () => {
  assert.equal(data.zaci.length, 86);
  const kody = new Set(data.zaci.map((z) => z.kod));
  assert.equal(kody.size, 86);
  for (const a of data.absence) assert.ok(kody.has(a.zak));
  for (const z of data.znamky) assert.ok(kody.has(z.zak) && z.znamka >= 1 && z.znamka <= 5);
  const ucitele = new Set(data.ucitele.map((u) => u.kod));
  for (const u of data.uvazky) assert.ok(ucitele.has(u.ucitel) && u.oduceno > 0);
});

test('zameškané hodiny v předmětu nikdy nepřesáhnou odučené', () => {
  for (const s of vypocet.souhrny.values()) {
    for (const p of s.predmety) assert.ok(p.zameskano <= p.oduceno, `${s.zak} ${p.predmet}`);
  }
});

test('ředitel má výzvu podle § 68, důtku ředitele a jednání', () => {
  const r = ukolyPro(ukoly, { role: 'reditel' });
  assert.equal(r.filter((u) => u.akce === 'vyzva_68').length, 1);
  assert.equal(r.filter((u) => u.akce === 'opatreni').length, 2);
  const vyzva = r.find((u) => u.akce === 'vyzva_68');
  const s = vypocet.souhrny.get(vyzva.zak);
  assert.equal(s.souvisla.dnu, 6);
  assert.equal(s.neomluvene, 24);
  assert.equal(s.navrh.druh, 'jednani_vylouceni');
});

test('třídní 2.B vidí připravené situace', () => {
  const t = ukolyPro(ukoly, { role: 'ucitel', kod: 'U03' });
  const druhy = t.filter((u) => u.akce === 'opatreni').map((u) => vypocet.souhrny.get(u.zak).navrh.druh).sort();
  assert.deepEqual(druhy, ['dutka_rs', 'dutka_tu', 'napomenuti_tu']);
  assert.ok(t.some((u) => u.akce === 'prospech'));
  assert.ok(t.some((u) => u.akce === 'absence_upozorneni' && u.zavaznost === 3));
  // Žák s napomenutím a 11 neomluvenými hodinami: návrh je důtka ředitele, ne znovu napomenutí.
  const s = [...vypocet.souhrny.values()].find((x) => x.ulozena.length);
  assert.equal(s.neomluvene, 11);
  assert.equal(s.navrh.druh, 'dutka_rs');
});

test('vyučující fyziky ve 3.A má doplnit známky celé třídě', () => {
  const u = vypocet.klasifikace.find((k) => k.trida === '3.A' && k.predmet === 'Fyzika');
  assert.equal(u.bezPodkladu, 22);
  assert.ok(ukolyPro(ukoly, { role: 'ucitel', kod: 'U06' }).some((x) => x.akce === 'doplnit_znamky'));
});

test('šablony: text se značkami neobsahuje jména a projde kontrolou', () => {
  const navrhy = [];
  for (const zak of data.zaci) {
    const s = vypocet.souhrny.get(zak.kod);
    if (s.celkem) navrhy.push(upozorneniNaAbsenci(zak, s, kontext));
    if (s.navrh) navrhy.push(oznameniOpatreni(zak, s, kontext));
    if (s.vyzva68) navrhy.push(vyzvaPodle68(zak, s, kontext));
    const k = vypocet.klasifikace.flatMap((u) => u.stavy).filter((x) => x.zak === zak.kod && x.hroziNedostatecna);
    if (k.length) navrhy.push(informaceOProspechu(zak, k, kontext));
  }
  assert.ok(navrhy.length > 60);
  for (const n of navrhy) {
    assert.equal(obsahujeJmeno(n.sablona, jmena), false, n.sablona);
    assert.equal(obsahujeJmeno(JSON.stringify(n.fakta), jmena), false);
    assert.deepEqual(zkontrolujNavrh(n.sablona, n.sablona, jmena), { ok: true, duvody: [] });
    const text = dosadZnacky(n.sablona, n.hodnoty);
    assert.deepEqual(znackyVTextu(text), [], text);
    assert.ok(n.adresat.komu.length >= 1);
  }
});

test('zletilému žákovi jde výzva přímo, ne rodiči', () => {
  const u = ukoly.find((x) => x.akce === 'vyzva_68');
  const zak = data.zaci.find((z) => z.kod === u.zak);
  const n = vyzvaPodle68(zak, vypocet.souhrny.get(zak.kod), kontext);
  assert.equal(n.adresat.zletily, true);
  assert.deepEqual(n.adresat.komu.map((k) => k.role), ['žák']);
  assert.match(n.sablona, /10 dnů od doručení/);
  assert.equal(n.schvaluje, 'reditel');
});
