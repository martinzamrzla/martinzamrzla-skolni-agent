// Zátěžová zkouška: celá sborovna najednou. 50 učitelů, 2 zástupci a ředitelka
// jsou přihlášeni současně, poslouchají změny a pracují ve stejnou chvíli.
// Spuštění: node --disable-warning=ExperimentalWarning tools/zatez.mjs
// Funkci zkouska() používá i test/zatez.test.mjs.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { spust } from '../server/server.mjs';
import { prihlas } from './klient.mjs';
import { velkaSkola } from './velka-skola.mjs';

const percentil = (cisla, p) => {
  const s = [...cisla].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const mereno = async (prace) => {
  const start = performance.now();
  const vysledek = await prace();
  return { ms: performance.now() - start, vysledek };
};

export async function zkouska() {
  const slozka = mkdtempSync(join(tmpdir(), 'skolni-agent-zatez-'));
  // Soubor na disku, ne paměť: zkouška má zahrnout i skutečné zápisy.
  const beh = await spust({ cestaDb: join(slozka, 'skola.sqlite') });
  const zprava = { chyby: [] };
  const lide = new Map();
  try {
    const reditelka = await prihlas(beh.adresa, { osoba: 'U01' });
    const nahrani = await mereno(() => reditelka.post('/api/data', { soubory: velkaSkola() }));
    if (nahrani.vysledek.stav !== 200) throw new Error(`nahrání dat: ${nahrani.vysledek.telo.chyba}`);
    zprava.skola = nahrani.vysledek.telo;
    zprava.nahraniMs = Math.round(nahrani.ms);

    // 1. Ráno: všech 53 lidí se přihlásí, načte svá data a začne poslouchat změny.
    const kody = Array.from({ length: 53 }, (_, i) => `U${String(i + 1).padStart(2, '0')}`);
    const nacteni = await Promise.all(kody.map((kod) => mereno(async () => {
      const k = kod === 'U01' ? reditelka : await prihlas(beh.adresa, { osoba: kod });
      lide.set(kod, k);
      const [ja, data, fronta] = await Promise.all([k.get('/api/ja'), k.get('/api/data'), k.get('/api/fronta')]);
      if (ja.stav !== 200 || data.stav !== 200 || fronta.stav !== 200) zprava.chyby.push(`načtení ${kod}`);
      await k.poslouchej();
      return { kod, bajtu: data.prenoseno, zaku: data.telo.data.zaci.length };
    })));
    zprava.prihlaseno = beh.pripojeno();
    zprava.nacteniP95Ms = Math.round(percentil(nacteni.map((n) => n.ms), 95));
    zprava.dataVedeniKB = Math.round(nacteni.find((n) => n.vysledek.kod === 'U01').vysledek.bajtu / 1024);
    zprava.dataUcitelKB = Math.round(percentil(nacteni.filter((n) => !['U01', 'U02', 'U03'].includes(n.vysledek.kod)).map((n) => n.vysledek.bajtu), 50) / 1024);

    const vypocet = beh.skola.vypocet();
    const tridni = beh.skola.data.tridy.map((t) => ({ kod: t.tridni, trida: t.trida }));
    const zakSOpatrenim = (trida, druh) => beh.skola.data.zaci.find((z) => z.trida === trida && vypocet.souhrny.get(z.kod).navrh?.druh === druh)?.kod;

    // 2. Všech 50 učitelů ve stejnou chvíli založí návrh. Ředitelka má dostat
    //    každou důtku ředitele hned, jak vznikne.
    const start = performance.now();
    const zalozeni = await Promise.all(kody.slice(3).map((kod) => mereno(async () => {
      const k = lide.get(kod);
      const moje = tridni.find((t) => t.kod === kod);
      const profil = beh.skola.profil(kod);
      const pozadavek = moje
        ? { druh: 'opatreni', zak: zakSOpatrenim(moje.trida, 'dutka_rs') ?? zakSOpatrenim(moje.trida, 'dutka_tu') }
        : { druh: 'tematicky_plan', trida: profil.uci[0].trida, predmet: profil.uci[0].predmet, udaje: { od: '2027-02-01', do: '2027-06-30', temata: 'Téma A; 20\nTéma B; 20' } };
      const r = await k.post('/api/navrhy', pozadavek);
      if (r.stav !== 201) zprava.chyby.push(`založení ${kod}: ${r.stav} ${r.telo.chyba}`);
      return r.telo.navrh;
    })));
    const navrhy = zalozeni.map((z) => z.vysledek).filter(Boolean);
    zprava.zalozeno = navrhy.length;
    zprava.zalozeniP95Ms = Math.round(percentil(zalozeni.map((z) => z.ms), 95));
    const proReditelku = navrhy.filter((n) => n.schvaluje === 'reditel');
    await Promise.all(navrhy.map((n) => reditelka.cekej((u) => u.typ === 'fronta' && u.navrh === n.id, 5000).catch(() => zprava.chyby.push(`ředitelka nedostala ${n.id}`))));
    const doruceno = navrhy.map((n) => reditelka.udalosti.find((u) => u.navrh === n.id)?.prijato - start).filter(Number.isFinite);
    zprava.udalostiUReditelky = doruceno.length;
    zprava.oznameniKeSchvaleni = reditelka.udalosti.filter((u) => u.oznameni?.startsWith('Nový návrh ke schválení')).length;
    zprava.posledniUdalostMs = Math.round(Math.max(...doruceno));
    zprava.frontaReditelky = (await reditelka.get('/api/fronta')).telo.navrhy.length;

    // 3. Učitelé upravují text (každý třikrát po sobě) a vedení zároveň schvaluje.
    const upravy = [];
    const prace = navrhy.map(async (n) => {
      const k = lide.get(n.autor);
      let verze = n.verze;
      for (let i = 0; i < 3; i += 1) {
        const m = await mereno(() => k.patch(`/api/navrhy/${n.id}`, { text: `${n.text}\nÚprava ${i + 1}.`, verze }));
        upravy.push(m.ms);
        if (m.vysledek.stav !== 200) zprava.chyby.push(`úprava ${n.id}: ${m.vysledek.stav} ${m.vysledek.telo.chyba}`);
        else verze = m.vysledek.telo.navrh.verze;
      }
      return { id: n.id, verze, schvaluje: n.schvaluje };
    });
    const upravene = await Promise.all(prace);
    zprava.uprav = upravy.length;
    zprava.upravyP95Ms = Math.round(percentil(upravy, 95));

    // 4. Oba zástupci a ředitelka schvalují tytéž návrhy ve stejnou chvíli.
    //    Každý návrh smí být schválen právě jednou.
    const schvaleni = await Promise.all(upravene.map(async (n) => {
      const kdo = n.schvaluje === 'reditel' ? ['U01'] : ['U01', 'U02', 'U03'];
      const odpovedi = await Promise.all(kdo.map((kod) => lide.get(kod).post(`/api/navrhy/${n.id}/schval`, { verze: n.verze })));
      return odpovedi.map((o) => o.stav);
    }));
    zprava.schvaleno = schvaleni.filter((s) => s.filter((x) => x === 200).length === 1).length;
    zprava.dvojiSchvaleni = schvaleni.filter((s) => s.filter((x) => x === 200).length > 1).length;
    const zaznam = (await reditelka.get('/api/fronta')).telo.zaznam;
    zprava.schvaleniVZaznamu = zaznam.filter((r) => r.akce === 'schválil').length;

    // 5. Každý autor se o schválení dozvěděl.
    await Promise.all(navrhy.map((n) => lide.get(n.autor).cekej((u) => u.typ === 'fronta' && u.oznameni?.includes('je schválený'), 5000).catch(() => zprava.chyby.push(`autor ${n.autor} se nedozvěděl o schválení`))));
    zprava.autoruSOznamenim = navrhy.filter((n) => lide.get(n.autor).udalosti.some((u) => u.oznameni?.includes('je schválený'))).length;
    zprava.dutekReditele = proReditelku.length;
    zprava.pametMB = Math.round(process.memoryUsage().rss / 1048576);
    zprava.celkemPozadavku = 53 * 4 + navrhy.length + upravy.length + schvaleni.flat().length;
  } finally {
    for (const k of lide.values()) await k.zavri();
    await beh.zavri();
    rmSync(slozka, { recursive: true, force: true });
  }
  return zprava;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const z = await zkouska();
  console.log(JSON.stringify(z, null, 2));
  process.exit(z.chyby.length ? 1 : 0);
}
