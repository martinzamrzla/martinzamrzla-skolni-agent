// Server: přihlášení, oprávnění, výřez dat, změny v reálném čase, souběh, trvalost.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { spust } from '../server/server.mjs';
import { aiBedrock, aiSluzba } from '../server/ai.mjs';
import { Uloziste } from '../server/uloziste.mjs';
import { Klient, prihlas } from '../tools/klient.mjs';
import { spustZkusebniAi } from '../tools/zkusebni-ai.mjs';
import { UKAZKA } from '../web/data/ukazka.js';

// Ukázková škola: U01 ředitelka, U02 zástupce, U03 třídní 2.B (český jazyk ve všech třídách),
// U05 třídní 1.A, U07 biologie bez třídy.
const cekejMs = (ms) => new Promise((h) => setTimeout(h, ms));

// Co test otevřel, se po něm zavře, i když selže. Jinak by otevřený server držel běh testů.
const otevrene = [];
test.afterEach(async () => {
  for (const zavri of otevrene.splice(0)) await zavri().catch(() => {});
});
async function server(volby = {}) {
  const beh = await spust(volby);
  let zavreno = false;
  const puvodni = beh.zavri;
  beh.zavri = async () => {
    if (zavreno) return;
    zavreno = true;
    await puvodni();
  };
  otevrene.push(beh.zavri);
  return beh;
}
async function skolaSLidmi(volby = {}) {
  const beh = await server(volby);
  const lide = {};
  for (const kod of ['U01', 'U02', 'U03', 'U05', 'U07']) lide[kod] = await prihlas(beh.adresa, { osoba: kod });
  const zavri = async () => {
    for (const k of Object.values(lide)) await k.zavri();
    await beh.zavri();
  };
  otevrene.unshift(zavri);
  return { beh, ...lide, zavri };
}
// Žák 2.B s 11 neomluvenými hodinami (návrh: důtka ředitele) a žák se 2 hodinami (napomenutí).
function zaci(beh) {
  const v = beh.skola.vypocet();
  const podle = (druh) => beh.skola.data.zaci.find((z) => z.trida === '2.B' && v.souhrny.get(z.kod).navrh?.druh === druh).kod;
  return { dutkaRs: podle('dutka_rs'), napomenuti: podle('napomenuti_tu'), dutkaTu: podle('dutka_tu') };
}

test('bez přihlášení se k datům nikdo nedostane a zápis vyžaduje hlavičku aplikace', async () => {
  const beh = await server();
  const cizi = new Klient(beh.adresa);
  assert.equal((await cizi.get('/api/data')).stav, 401);
  assert.equal((await cizi.get('/api/fronta')).stav, 401);
  assert.equal((await cizi.get('/api/udalosti')).stav, 401);
  assert.equal((await cizi.volej('POST', '/api/prihlaseni', { osoba: 'U03' }, { bezHlavicky: true })).stav, 403);
  assert.equal((await cizi.post('/api/prihlaseni', { osoba: 'NEEXISTUJE' })).stav, 400);
  assert.equal((await cizi.get('/../server/skola.mjs')).stav, 404);
  await beh.zavri();
});

test('každý dostane jen svůj výřez dat a nikdo kontakty', async () => {
  const s = await skolaSLidmi();
  const reditel = (await s.U01.get('/api/data')).telo.data;
  const tridni = (await s.U03.get('/api/data')).telo.data;
  const biologie = (await s.U07.get('/api/data')).telo.data;

  assert.equal(reditel.zaci.length, 86);
  assert.equal(reditel.podpora.length, 6);
  for (const d of [reditel, tridni, biologie]) assert.ok(d.zaci.every((z) => z.zastupce === '' && z.emailZastupce === '' && z.narozen === ''));

  // Třídní 2.B: celá docházka své třídy, v ostatních třídách jen svůj předmět.
  const tridaZaka = new Map(reditel.zaci.map((z) => [z.kod, z.trida]));
  assert.ok(tridni.absence.some((a) => tridaZaka.get(a.zak) === '2.B' && a.predmet === 'Fyzika'));
  assert.ok(tridni.znamky.filter((z) => tridaZaka.get(z.zak) !== '2.B').every((z) => z.predmet === 'Český jazyk'));
  assert.ok(tridni.podpora.every((p) => tridaZaka.get(p.zak) === '2.B'));
  assert.equal(tridni.podpora.length, 2);

  // Vyučující bez třídy: jen svůj předmět, žádná opatření ani plány podpory.
  assert.ok(biologie.znamky.length > 0 && biologie.znamky.every((z) => z.predmet === 'Biologie'));
  assert.ok(biologie.absence.every((a) => a.predmet === 'Biologie'));
  assert.equal(biologie.podpora.length, 0);
  assert.equal(biologie.opatreni.length, 0);
  await s.zavri();
});

test('ředitelka vidí návrh učitelky hned; nezúčastněný učitel ne', async () => {
  const s = await skolaSLidmi();
  const z = zaci(s.beh);
  await Promise.all([s.U01.poslouchej(), s.U03.poslouchej(), s.U05.poslouchej()]);

  const start = performance.now();
  const r = await s.U03.post('/api/navrhy', { druh: 'opatreni', zak: z.dutkaRs });
  assert.equal(r.stav, 201);
  const navrh = r.telo.navrh;
  assert.equal(navrh.schvaluje, 'reditel');
  assert.equal(navrh.autor, 'U03');
  assert.match(navrh.text, /Mgr\. Alena Kovářová/);
  // K obrazovce jdou jména adresátů, ne jejich kontakty ani podklady pro model.
  assert.deepEqual(navrh.adresat.komu.map((x) => x.role), ['žák', 'zákonný zástupce']);
  assert.ok(!JSON.stringify(navrh).includes('@') && !('hodnoty' in navrh) && !('fakta' in navrh) && !('sablona' in navrh));
  assert.ok(!JSON.stringify((await s.U01.get('/api/fronta')).telo).includes('@'));

  const udalost = await s.U01.cekej((u) => u.typ === 'fronta' && u.navrh === navrh.id);
  assert.match(udalost.oznameni, /Nový návrh ke schválení: .*důtka ředitele školy.*Mgr\. Jana Horáková/);
  assert.ok(udalost.prijato - start < 500, 'událost dorazí do půl sekundy');
  assert.ok((await s.U01.get('/api/fronta')).telo.navrhy.some((n) => n.id === navrh.id));

  // Autorka dostane událost bez oznámení; třídní 1.A nedostane nic a návrh nevidí.
  assert.equal((await s.U03.cekej((u) => u.typ === 'fronta' && u.navrh === navrh.id)).oznameni, null);
  await cekejMs(100);
  assert.equal(s.U05.udalosti.filter((u) => u.typ === 'fronta').length, 0);
  assert.equal((await s.U05.get('/api/fronta')).telo.navrhy.length, 0);
  assert.equal((await s.U05.patch(`/api/navrhy/${navrh.id}`, { text: 'x', verze: 1 })).stav, 404);

  // Schválit smí jen ředitelka; učitelka se o schválení dozví hned.
  assert.equal((await s.U03.post(`/api/navrhy/${navrh.id}/schval`, { verze: navrh.verze })).stav, 403);
  assert.equal((await s.U02.post(`/api/navrhy/${navrh.id}/schval`, { verze: navrh.verze })).stav, 403);
  const schvaleno = await s.U01.post(`/api/navrhy/${navrh.id}/schval`, { verze: navrh.verze });
  assert.equal(schvaleno.stav, 200);
  assert.equal(schvaleno.telo.navrh.schvalil, 'Mgr. Alena Kovářová');
  const zprava = await s.U03.cekej((u) => u.typ === 'fronta' && u.oznameni);
  assert.match(zprava.oznameni, /je schválený.*Mgr\. Alena Kovářová/);
  await s.zavri();
});

test('odesláním se opatření zapíše k žákovi a úkol zmizí všem', async () => {
  const s = await skolaSLidmi();
  const z = zaci(s.beh);
  await s.U01.poslouchej();
  const { navrh } = (await s.U03.post('/api/navrhy', { druh: 'opatreni', zak: z.dutkaRs })).telo;
  const schvaleny = (await s.U01.post(`/api/navrhy/${navrh.id}/schval`, { verze: navrh.verze })).telo.navrh;
  assert.ok(s.beh.skola.vypocet().ukoly.some((u) => u.akce === 'opatreni' && u.zak === z.dutkaRs));
  assert.equal((await s.U03.post(`/api/navrhy/${navrh.id}/odeslano`, { verze: schvaleny.verze })).stav, 200);
  await s.U01.cekej((u) => u.typ === 'data');
  const data = (await s.U01.get('/api/data')).telo.data;
  assert.ok(data.opatreni.some((o) => o.zak === z.dutkaRs && o.druh === 'dutka_rs'));
  assert.ok(!s.beh.skola.vypocet().ukoly.some((u) => u.akce === 'opatreni' && u.zak === z.dutkaRs));
  // Další návrh téhož opatření už server nepřipraví.
  assert.equal((await s.U03.post('/api/navrhy', { druh: 'opatreni', zak: z.dutkaRs })).stav, 400);
  await s.zavri();
});

test('oprávnění k zakládání návrhů hlídá server', async () => {
  const s = await skolaSLidmi();
  const z = zaci(s.beh);
  // Třídní 1.A nesmí připravit opatření žákovi z 2.B, vyučující bez třídy pozvánku.
  assert.equal((await s.U05.post('/api/navrhy', { druh: 'opatreni', zak: z.napomenuti })).stav, 403);
  assert.equal((await s.U07.post('/api/navrhy', { druh: 'pozvanka', zak: z.napomenuti, udaje: {} })).stav, 403);
  assert.equal((await s.U03.post('/api/navrhy', { druh: 'zapis_porady', udaje: {} })).stav, 403);
  assert.equal((await s.U07.post('/api/navrhy', { druh: 'podklad_klasifikace', trida: '2.B', predmet: 'Matematika' })).stav, 403);
  assert.equal((await s.U07.post('/api/navrhy', { druh: 'podklad_klasifikace', trida: '2.B', predmet: 'Biologie' })).stav, 201);
  assert.equal((await s.U02.post('/api/navrhy', { druh: 'zapis_porady', udaje: { body: 'Klasifikace' } })).stav, 201);
  // Vyučující smí upozornit na docházku i ve třídě, kde není třídní.
  assert.equal((await s.U07.post('/api/navrhy', { druh: 'absence_upozorneni', zak: z.napomenuti })).stav, 201);
  assert.equal((await s.U03.post('/api/navrhy', { druh: 'cokoli' })).stav, 400);
  // Podmínky, které neplatí, server odmítne, i kdyby je prohlížeč poslal.
  assert.equal((await s.U03.post('/api/navrhy', { druh: 'vyzva_68', zak: z.napomenuti })).stav, 400);
  await s.zavri();
});

test('souběh: dvě úpravy téže verze, dva stejné návrhy, dvojí schválení', async () => {
  const s = await skolaSLidmi();
  const z = zaci(s.beh);
  const [a, b] = await Promise.all([
    s.U03.post('/api/navrhy', { druh: 'opatreni', zak: z.napomenuti }),
    s.U02.post('/api/navrhy', { druh: 'opatreni', zak: z.napomenuti }),
  ]);
  assert.deepEqual([a.stav, b.stav].sort(), [201, 409]);
  const navrh = (a.stav === 201 ? a : b).telo.navrh;
  assert.match((a.stav === 409 ? a : b).telo.chyba, /už takový návrh je/);

  const [u1, u2] = await Promise.all([
    s.U03.patch(`/api/navrhy/${navrh.id}`, { text: 'verze od třídní', verze: navrh.verze }),
    s.U02.patch(`/api/navrhy/${navrh.id}`, { text: 'verze od zástupce', verze: navrh.verze }),
  ]);
  assert.deepEqual([u1.stav, u2.stav].sort(), [200, 409]);
  const aktualni = (await s.U03.get('/api/fronta')).telo.navrhy.find((n) => n.id === navrh.id);
  assert.equal(aktualni.verze, navrh.verze + 1);

  const [s1, s2] = await Promise.all([
    s.U03.post(`/api/navrhy/${navrh.id}/schval`, { verze: aktualni.verze }),
    s.U02.post(`/api/navrhy/${navrh.id}/schval`, { verze: aktualni.verze }),
  ]);
  assert.deepEqual([s1.stav, s2.stav].sort(), [200, 409]);
  // Záznam má právě jedno schválení.
  const zaznam = (await s.U01.get('/api/fronta')).telo.zaznam.filter((r) => r.navrh === navrh.id && r.akce === 'schválil');
  assert.equal(zaznam.length, 1);
  await s.zavri();
});

test('školní řád mění jen vedení a změna dorazí všem', async () => {
  const s = await skolaSLidmi();
  await s.U03.poslouchej();
  assert.equal((await s.U03.put('/api/nastaveni', { skolniRad: { limitAbsenceProcent: 5 } })).stav, 403);
  assert.equal((await s.U01.put('/api/nastaveni', { skolniRad: { limitAbsenceProcent: 500 } })).stav, 400);
  assert.equal((await s.U01.put('/api/nastaveni', { skolniRad: { stupneOpatreni: [{ odHodin: 5 }, { odHodin: 3 }, { odHodin: 9 }, { odHodin: 17 }] } })).stav, 400);
  const pred = s.beh.skola.vypocet().ukoly.length;
  assert.equal((await s.U02.put('/api/nastaveni', { skolniRad: { limitAbsenceProcent: 20 } })).stav, 200);
  await s.U03.cekej((u) => u.typ === 'nastaveni');
  assert.equal((await s.U03.get('/api/ja')).telo.nastaveni.skolniRad.limitAbsenceProcent, 20);
  assert.ok(s.beh.skola.vypocet().ukoly.length > pred);
  await s.zavri();
});

test('data školy nahrává jen vedení a vadný soubor nic nezmění', async () => {
  const s = await skolaSLidmi();
  await s.U03.poslouchej();
  assert.equal((await s.U03.post('/api/data', { soubory: UKAZKA })).stav, 403);
  assert.equal((await s.U01.post('/api/data', { soubory: { ...UKAZKA, zaci: 'kod;jmeno\nZ1;Bez sloupců\n' } })).stav, 400);
  assert.equal(s.beh.skola.data.zaci.length, 86);
  const bezJednoho = { ...UKAZKA, zaci: UKAZKA.zaci.split('\n').filter((r) => !r.startsWith('Z001;')).join('\n') };
  const r = await s.U01.post('/api/data', { soubory: bezJednoho });
  assert.equal(r.stav, 200);
  assert.equal(r.telo.zaku, 85);
  await s.U03.cekej((u) => u.typ === 'data');
  assert.equal((await s.U01.get('/api/data')).telo.data.zaci.length, 85);
  // Kdo data nahrává, musí v nich zůstat.
  const bezReditelky = { ...UKAZKA, ucitele: UKAZKA.ucitele.split('\n').filter((r) => !r.startsWith('U01;')).join('\n') };
  assert.equal((await s.U01.post('/api/data', { soubory: bezReditelky })).stav, 400);
  await s.zavri();
});

test('kdo je právě přihlášen: počet všem, jména jen vedení', async () => {
  const s = await skolaSLidmi();
  await s.U01.poslouchej();
  await s.U03.poslouchej();
  await s.U05.poslouchej();
  const proVedeni = await s.U01.cekej((u) => u.typ === 'pritomni' && u.pocet === 3);
  assert.deepEqual(proVedeni.jmena, ['Mgr. Alena Kovářová', 'Mgr. Jana Horáková', 'Mgr. Lucie Sedláčková']);
  assert.equal((await s.U03.cekej((u) => u.typ === 'pritomni' && u.pocet === 3)).jmena, undefined);
  await s.U05.zavri();
  await s.U01.cekej((u) => u.typ === 'pritomni' && u.pocet === 2 && u.prijato > proVedeni.prijato);
  // Odhlášení ukončí proud i přístup.
  await s.U03.post('/api/odhlaseni');
  assert.equal((await s.U03.get('/api/fronta')).stav, 401);
  await s.zavri();
});

test('návrhy, záznam i zapsaná opatření přežijí restart serveru', async () => {
  const slozka = mkdtempSync(join(tmpdir(), 'skolni-agent-'));
  const cestaDb = join(slozka, 'skola.sqlite');
  let beh = await server({ cestaDb });
  let tridni = await prihlas(beh.adresa, { osoba: 'U03' });
  const z = zaci(beh);
  const { navrh } = (await tridni.post('/api/navrhy', { druh: 'opatreni', zak: z.napomenuti })).telo;
  await tridni.patch(`/api/navrhy/${navrh.id}`, { text: 'Upravený text', verze: navrh.verze });
  const s1 = (await tridni.post(`/api/navrhy/${navrh.id}/schval`, { verze: navrh.verze + 1 })).telo.navrh;
  await tridni.post(`/api/navrhy/${navrh.id}/odeslano`, { verze: s1.verze });
  await beh.zavri();

  beh = await server({ cestaDb });
  // Stará relace platí dál: je uložená v databázi.
  tridni = Object.assign(new Klient(beh.adresa), { cookie: tridni.cookie });
  const fronta = (await tridni.get('/api/fronta')).telo;
  assert.equal(fronta.navrhy.length, 1);
  assert.equal(fronta.navrhy[0].text, 'Upravený text');
  assert.equal(fronta.navrhy[0].stav, 'odeslano');
  assert.deepEqual(fronta.zaznam.map((r) => r.akce).reverse(), ['založil návrh', 'upravil text', 'schválil', 'označil jako odeslané']);
  assert.ok(beh.skola.data.opatreni.some((o) => o.zak === z.napomenuti && o.druh === 'napomenuti_tu'));
  // Číslování návrhů pokračuje.
  const dalsi = (await tridni.post('/api/navrhy', { druh: 'opatreni', zak: z.dutkaTu })).telo.navrh;
  assert.equal(dalsi.id, 'N00002');
  await beh.zavri();
  rmSync(slozka, { recursive: true, force: true });
});

test('režim školy: hesla, zámek po pokusech, vynucená změna prvního hesla', async () => {
  const beh = await server({ rezim: 'skola' });
  // Škola v ostrém režimu začíná bez dat; pro test je vložíme přímo a založíme účet.
  beh.skola.u.nahradSoubory(UKAZKA);
  beh.skola.nactiData();
  const prvni = 'prvni-heslo-od-spravce';
  const vlastni = 'moje-vlastni-heslo-2026';
  await beh.ucty.nastavHeslo('horakova', 'U03', prvni);

  const k = new Klient(beh.adresa);
  assert.equal((await k.get('/api/verejne')).telo.osoby, undefined);
  assert.equal((await k.post('/api/prihlaseni', { osoba: 'U03' })).stav, 401);
  assert.equal((await k.post('/api/prihlaseni', { login: 'horakova', heslo: 'spatne-heslo-1' })).stav, 401);
  assert.equal((await k.post('/api/prihlaseni', { login: 'nikdo', heslo: prvni })).telo.chyba, 'Přihlašovací jméno nebo heslo nesouhlasí.');

  const r = await k.post('/api/prihlaseni', { login: 'Horakova', heslo: prvni });
  assert.equal(r.stav, 200);
  assert.equal(r.telo.musiZmenit, true);
  assert.match(k.cookie, /^sa_relace=/);
  // Dokud si heslo nezmění, k datům se nedostane.
  assert.equal((await k.get('/api/data')).stav, 403);
  assert.equal((await k.get('/api/ja')).telo.musiZmenit, true);
  assert.equal((await k.post('/api/heslo', { stare: prvni, nove: 'kratke' })).stav, 401);
  assert.equal((await k.post('/api/heslo', { stare: prvni, nove: vlastni })).stav, 200);
  assert.equal((await k.get('/api/data')).stav, 200);
  assert.equal((await k.get('/api/ja')).telo.ja.kod, 'U03');

  // Pět špatných pokusů účet na čas zamkne, i pro správné heslo.
  const utocnik = new Klient(beh.adresa);
  for (let i = 0; i < 5; i += 1) assert.equal((await utocnik.post('/api/prihlaseni', { login: 'horakova', heslo: `hadani-${i}-xxxx` })).stav, 401);
  const zamceno = await utocnik.post('/api/prihlaseni', { login: 'horakova', heslo: vlastni });
  assert.equal(zamceno.stav, 401);
  assert.match(zamceno.telo.chyba, /zamčený/);
  // Hesla ani klíče relací nejsou v databázi čitelně.
  const ucet = beh.ucty.db.prepare('SELECT * FROM ucty').get();
  assert.ok(!JSON.stringify(ucet).includes(vlastni));
  assert.ok(!JSON.stringify(beh.ucty.db.prepare('SELECT * FROM relace').all()).includes(k.cookie.split('=')[1]));
  await beh.zavri();
});

test('AI: do služby jde text bez jmen, kontrola odmítne nové číslo', async () => {
  const sluzba = await spustZkusebniAi();
  const s = await skolaSLidmi({ ai: () => aiSluzba(sluzba.adresa, 'https://skola.example') });
  const z = zaci(s.beh);
  const { navrh } = (await s.U03.post('/api/navrhy', { druh: 'absence_upozorneni', zak: z.napomenuti })).telo;
  const r = await s.U03.post(`/api/navrhy/${navrh.id}/vylepsi`, { verze: navrh.verze });
  assert.equal(r.stav, 200);
  assert.equal(r.telo.kontrola.ok, true);
  assert.match(r.telo.navrh.text, /^Vážení,/);
  assert.equal(r.telo.navrh.zdrojTextu, 'ai');
  const zak = s.beh.skola.data.zaci.find((x) => x.kod === z.napomenuti);
  assert.ok(r.telo.navrh.text.includes(`${zak.jmeno} ${zak.prijmeni}`), 'jméno se po návratu dosadí zpět');
  // Co služba dostala: značky místo jmen, žádné jméno žáka ani učitelky.
  const odeslano = sluzba.prijato[0];
  assert.ok(odeslano.text.includes('[ZAK]') && odeslano.text.includes('[UCITEL]'));
  assert.ok(!odeslano.text.includes(zak.prijmeni) && !odeslano.text.includes('Horáková'));
  assert.ok(!JSON.stringify(odeslano.fakta).includes(zak.prijmeni));
  assert.equal(odeslano.origin, 'https://skola.example');

  // Text se jménem server do služby nepošle.
  const sJmenem = (await s.U03.patch(`/api/navrhy/${navrh.id}`, { text: `${r.telo.navrh.text}\nMluvila jsem s paní Kovářovou.`, verze: r.telo.navrh.verze })).telo.navrh;
  const odmitnuto = await s.U03.post(`/api/navrhy/${navrh.id}/vylepsi`, { verze: sJmenem.verze });
  assert.equal(odmitnuto.stav, 400);
  assert.match(odmitnuto.telo.chyba, /obsahuje jména/);
  assert.equal(sluzba.prijato.length, 1);
  await s.zavri();

  const s2 = await skolaSLidmi({ ai: () => aiSluzba(`${sluzba.adresa}?vada=cislo`) });
  const n2 = (await s2.U03.post('/api/navrhy', { druh: 'absence_upozorneni', zak: zaci(s2.beh).napomenuti })).telo.navrh;
  const vadne = await s2.U03.post(`/api/navrhy/${n2.id}/vylepsi`, { verze: n2.verze });
  assert.equal(vadne.telo.kontrola.ok, false);
  assert.match(vadne.telo.kontrola.duvody.join(' '), /48/);
  assert.equal(vadne.telo.navrh.text, n2.text);
  // Výzva podle § 68 se do AI nenabízí vůbec.
  const vyzvaZak = s2.beh.skola.vypocet().ukoly.find((u) => u.akce === 'vyzva_68').zak;
  const vyzva = (await s2.U01.post('/api/navrhy', { druh: 'vyzva_68', zak: vyzvaZak })).telo.navrh;
  assert.equal((await s2.U01.post(`/api/navrhy/${vyzva.id}/vylepsi`, { verze: vyzva.verze })).stav, 400);
  await s2.zavri();
  await sluzba.zavri();
});

test('AI přes Bedrock: denní strop útraty platí i po restartu a text se neloguje', async () => {
  const uloziste = new Uloziste();
  const logy = [];
  let volani = 0;
  const model = async (zadani) => {
    volani += 1;
    assert.match(zadani.user, /^<navrh>/);
    // 100 000 tokenů na vstupu a 20 000 na výstupu = 0,33 + 0,33 USD
    return { text: 'Vážení,\n\n[ZAK]\n\n[UCITEL]', vstupTokeny: 100_000, vystupTokeny: 20_000 };
  };
  const nova = () => aiBedrock({ model, uloziste, denniStropUsd: 1.35, ted: () => new Date('2026-11-26T10:00:00Z'), log: (r) => logy.push(r) });
  const pozadavek = { uloha: 'prospech', text: 'Dobrý den,\n\n[ZAK] tajná věta\n\n[UCITEL]', fakta: {} };
  let ai = nova();
  assert.match(await ai.volej(pozadavek), /^Vážení/);
  assert.ok(Math.abs(ai.utrataDnes().utrata - 0.66) < 1e-9);
  await ai.volej(pozadavek);
  // Po "restartu" (nová instance nad stejnou databází) útrata zůstává a třetí volání neprojde.
  ai = nova();
  assert.equal(ai.utrataDnes().volani, 2);
  await assert.rejects(() => ai.volej(pozadavek), (chyba) => chyba.stav === 429 && /limit AI je vyčerpaný/.test(chyba.message));
  assert.equal(volani, 2);
  // Další den se počítá od nuly.
  const zitra = aiBedrock({ model, uloziste, denniStropUsd: 1.35, ted: () => new Date('2026-11-27T08:00:00Z') });
  assert.equal(zitra.utrataDnes().utrata, 0);
  // Neplatný vstup model nezavolá; do logu nejde text.
  await assert.rejects(() => zitra.volej({ uloha: 'vyzva_68', text: 'x' }), (chyba) => chyba.stav === 400);
  assert.ok(!logy.join('\n').includes('tajná věta') && logy.join('\n').includes('prospech'));
  uloziste.zavri();
});

test('souběžná volání AI strop společně nepřekročí', async () => {
  const uloziste = new Uloziste();
  let volani = 0;
  const model = async () => {
    volani += 1;
    await cekejMs(20);
    return { text: 'x', vstupTokeny: 10_000, vystupTokeny: 1_000 };
  };
  const ai = aiBedrock({ model, uloziste, denniStropUsd: 0.2, odhadVolaniUsd: 0.05 });
  const vysledky = await Promise.allSettled(Array.from({ length: 10 }, () => ai.volej({ uloha: 'prospech', text: 'Dobrý den', fakta: {} })));
  assert.equal(vysledky.filter((v) => v.status === 'fulfilled').length, 4);
  assert.equal(volani, 4);
  uloziste.zavri();
});

test('veřejná ukázka: vlastní data nenahraje ani vedení', async () => {
  const beh = await server({ bezNahravani: true });
  const reditelka = await prihlas(beh.adresa, { osoba: 'U01' });
  assert.equal((await reditelka.get('/api/ja')).telo.nahravani, false);
  assert.equal((await reditelka.post('/api/data', { soubory: UKAZKA })).stav, 403);
  assert.equal((await reditelka.post('/api/ukazka/obnov')).stav, 200);
});

// ---- veřejná ukázka: každý návštěvník má vlastní kopii školy ----

async function navstevnik(beh, osoba, skola) {
  const kod = skola ?? (await new Klient(beh.adresa).post('/api/piskoviste')).telo.kod;
  const k = await prihlas(beh.adresa, { osoba, skola: kod, bezCookie: true });
  return k;
}

test('veřejná ukázka: dva návštěvníci si navzájem nevidí práci', async () => {
  const beh = await server({ piskoviste: true, bezNahravani: true });
  const bezKodu = new Klient(beh.adresa);
  assert.deepEqual((await bezKodu.get('/api/verejne')).telo, { rezim: 'ukazka', piskoviste: true, zalozit: true });
  assert.equal((await bezKodu.post('/api/prihlaseni', { osoba: 'U03' })).stav, 400);
  assert.equal((await bezKodu.get('/api/verejne?skola=NEEXISTUJE')).stav, 404);

  const ucitelkaA = await navstevnik(beh, 'U03');
  const reditelkaA = await navstevnik(beh, 'U01', ucitelkaA.skola);
  const reditelkaB = await navstevnik(beh, 'U01');
  assert.notEqual(ucitelkaA.skola, reditelkaB.skola);
  assert.match(ucitelkaA.skola, /^[A-Z2-9]{8}$/);
  assert.equal(ucitelkaA.cookie, '', 'ukázka nepoužívá cookie');
  assert.equal(beh.prostory.size, 2);

  await Promise.all([reditelkaA.poslouchej(), reditelkaB.poslouchej()]);
  const skolaA = beh.prostory.get(ucitelkaA.skola).skola;
  const v = skolaA.vypocet();
  const zak = skolaA.data.zaci.find((z) => z.trida === '2.B' && v.souhrny.get(z.kod).navrh?.druh === 'dutka_rs').kod;
  const { navrh } = (await ucitelkaA.post('/api/navrhy', { druh: 'opatreni', zak })).telo;

  // Ředitelka ve stejné škole návrh dostane, ředitelka v cizí kopii ne.
  await reditelkaA.cekej((u) => u.typ === 'fronta' && u.navrh === navrh.id);
  await cekejMs(100);
  assert.equal(reditelkaB.udalosti.filter((u) => u.typ === 'fronta').length, 0);
  assert.equal((await reditelkaA.get('/api/fronta')).telo.navrhy.length, 1);
  assert.equal((await reditelkaB.get('/api/fronta')).telo.navrhy.length, 0);
  // Počet přihlášených se počítá za každou školu zvlášť.
  assert.equal((await reditelkaB.cekej((u) => u.typ === 'pritomni')).pocet, 1);

  // Klíč jedné školy v jiné neplatí.
  const cizi = Object.assign(new Klient(beh.adresa), { klic: ucitelkaA.klic, skola: reditelkaB.skola });
  assert.equal((await cizi.get('/api/fronta')).stav, 401);
  // Vrácení do výchozího stavu se týká jen vlastní kopie.
  assert.equal((await reditelkaB.post('/api/ukazka/obnov')).stav, 200);
  assert.equal((await reditelkaA.get('/api/fronta')).telo.navrhy.length, 1);
  for (const k of [ucitelkaA, reditelkaA, reditelkaB]) await k.zavri();
});

test('veřejná ukázka: dvě osoby v jednom prohlížeči se nepletou', async () => {
  const beh = await server({ piskoviste: true });
  const ucitelka = await navstevnik(beh, 'U03');
  const reditelka = await navstevnik(beh, 'U01', ucitelka.skola);
  // Každá karta má svůj klíč; přihlášení jedné nepřepíše druhou.
  assert.equal((await ucitelka.get('/api/ja')).telo.ja.kod, 'U03');
  assert.equal((await reditelka.get('/api/ja')).telo.ja.kod, 'U01');
  await ucitelka.post('/api/odhlaseni');
  assert.equal((await ucitelka.get('/api/ja')).stav, 401);
  assert.equal((await reditelka.get('/api/ja')).stav, 200);
});

test('veřejná ukázka: nepoužívaná kopie zanikne a počet kopií je omezený', async () => {
  const beh = await server({ piskoviste: true, maxPiskovist: 2, necinnostMs: 150 });
  const prvni = await navstevnik(beh, 'U03');
  await prvni.poslouchej();
  const druhy = await navstevnik(beh, 'U03');
  // Obě kopie jsou čerstvé, třetí se nevejde.
  const plno = await new Klient(beh.adresa).post('/api/piskoviste');
  assert.equal(plno.stav, 503);
  await cekejMs(250);
  // Po době nečinnosti místo uvolní; stará kopie i její klíč přestanou platit.
  assert.equal((await new Klient(beh.adresa).post('/api/piskoviste')).stav, 201);
  const po = await prvni.get('/api/ja');
  assert.equal(po.stav, 404);
  assert.equal(po.telo.duvod, 'skola');
  assert.equal((await druhy.get('/api/ja')).stav, 404);
  assert.equal(beh.prostory.size, 1);
  await prvni.zavri();
});

test('ostrý režim klíč v hlavičce nepřijímá a kopie škol nezakládá', async () => {
  const beh = await server({ rezim: 'skola' });
  beh.skola.u.nahradSoubory(UKAZKA);
  beh.skola.nactiData();
  await beh.ucty.nastavHeslo('horakova', 'U03', 'prvni-heslo-od-spravce', false);
  const k = new Klient(beh.adresa);
  const r = await k.post('/api/prihlaseni', { login: 'horakova', heslo: 'prvni-heslo-od-spravce', bezCookie: true });
  assert.equal(r.telo.klic, undefined);
  assert.match(k.cookie, /^sa_relace=/);
  const klic = k.cookie.split('=')[1];
  const hlavickou = Object.assign(new Klient(beh.adresa), { klic });
  assert.equal((await hlavickou.get('/api/ja')).stav, 401);
  assert.equal((await new Klient(beh.adresa).post('/api/piskoviste')).stav, 404);
  await assert.rejects(() => spust({ rezim: 'skola', piskoviste: true }), /jen v ukázkovém režimu/);
});
