// Ověření běžící ukázky zvenku: node tools/overeni.mjs https://adresa [--ai]
// Přihlásí učitelku a ředitelku, změří, za jak dlouho ředitelce dorazí návrh
// učitelky, a po sobě uklidí. S přepínačem --ai udělá i jedno skutečné volání
// modelu (stojí pár centů). Určeno pro ukázkový režim.

import { Klient, prihlas } from './klient.mjs';

const adresa = process.argv[2];
const sAi = process.argv.includes('--ai');
if (!adresa) {
  console.error('Použití: node tools/overeni.mjs https://adresa [--ai]');
  process.exit(1);
}

const vysledek = { adresa, chyby: [] };
// Veřejná ukázka dává každému návštěvníkovi vlastní kopii školy; tady si ji založíme.
const verejne = (await new Klient(adresa).get('/api/verejne')).telo;
vysledek.vlastniKopie = Boolean(verejne.zalozit);
const skola = verejne.zalozit ? (await new Klient(adresa).post('/api/piskoviste')).telo.kod : undefined;
const udaje = (osoba, kod = skola) => (kod ? { osoba, skola: kod, bezCookie: true } : { osoba });
const ucitelka = await prihlas(adresa, udaje('U03'));
const reditelka = await prihlas(adresa, udaje('U01'));
try {
  const [ja, data] = await Promise.all([reditelka.get('/api/ja'), reditelka.get('/api/data')]);
  vysledek.rezim = ja.telo.rezim;
  vysledek.aiZapnuta = ja.telo.ai;
  vysledek.nahravani = ja.telo.nahravani;
  vysledek.zaku = data.telo.data.zaci.length;
  vysledek.dataKB = Math.round(data.prenoseno / 1024);

  await reditelka.poslouchej();
  await ucitelka.poslouchej();
  const pritomni = await reditelka.cekej((u) => u.typ === 'pritomni' && u.pocet >= 2, 8000);
  vysledek.pritomni = pritomni.pocet;

  // Žák 2.B, kterému školní řád předpokládá důtku ředitele.
  const ukol = (await ucitelka.get('/api/fronta')).telo.navrhy.find((n) => n.druh === 'opatreni');
  if (ukol) vysledek.chyby.push('ukázka není ve výchozím stavu, návrh opatření už existuje');
  const zaci = data.telo.data;
  const neomluvene = new Map();
  for (const a of zaci.absence) if (a.stav === 'N') neomluvene.set(a.zak, (neomluvene.get(a.zak) ?? 0) + a.hodin);
  const zak = zaci.zaci.find((z) => z.trida === '2.B' && neomluvene.get(z.kod) >= 9 && neomluvene.get(z.kod) <= 16);

  const start = performance.now();
  const zalozeni = await ucitelka.post('/api/navrhy', { druh: 'opatreni', zak: zak.kod });
  if (zalozeni.stav !== 201) throw new Error(`založení návrhu: ${zalozeni.stav} ${zalozeni.telo.chyba}`);
  const navrh = zalozeni.telo.navrh;
  const udalost = await reditelka.cekej((u) => u.typ === 'fronta' && u.navrh === navrh.id, 8000);
  vysledek.navrhUReditelkyMs = Math.round(udalost.prijato - start);
  vysledek.oznameni = Boolean(udalost.oznameni);
  vysledek.schvaluje = navrh.schvaluje;
  vysledek.ucitelkaNesmiSchvalit = (await ucitelka.post(`/api/navrhy/${navrh.id}/schval`, { verze: navrh.verze })).stav === 403;

  // Proud událostí musí vydržet déle než jeden tep serveru (15 s).
  await new Promise((h) => setTimeout(h, 20_000));
  const s2 = performance.now();
  const uprava = await ucitelka.patch(`/api/navrhy/${navrh.id}`, { text: `${navrh.text}\nDoplněno při ověření.`, verze: navrh.verze });
  const druha = await reditelka.cekej((u) => u.typ === 'fronta' && u.prijato > udalost.prijato + 15_000, 8000);
  vysledek.udalostPo20sMs = Math.round(druha.prijato - s2);
  if (uprava.stav !== 200) vysledek.chyby.push(`úprava: ${uprava.stav}`);

  if (sAi) {
    const zprava = (await ucitelka.post('/api/navrhy', { druh: 'absence_upozorneni', zak: zak.kod })).telo.navrh;
    const a = performance.now();
    const r = await ucitelka.post(`/api/navrhy/${zprava.id}/vylepsi`, { verze: zprava.verze });
    vysledek.ai = { stav: r.stav, chyba: r.telo.chyba, ms: Math.round(performance.now() - a), kontrola: r.telo.kontrola, zmenilText: r.telo.navrh ? r.telo.navrh.text !== zprava.text : false, zdrojTextu: r.telo.navrh?.zdrojTextu };
  }

  if (skola) {
    // Jiný návštěvník má jinou školu a z této nic nevidí.
    const cizi = await prihlas(adresa, udaje('U01', (await new Klient(adresa).post('/api/piskoviste')).telo.kod));
    vysledek.ciziSkolaNicNevidi = (await cizi.get('/api/fronta')).telo.navrhy.length === 0;
  }

  // Úklid: ukázka zpět do výchozího stavu.
  const obnova = await reditelka.post('/api/ukazka/obnov');
  vysledek.uklizeno = obnova.stav === 200;
} catch (chyba) {
  vysledek.chyby.push(chyba.message);
} finally {
  await ucitelka.zavri();
  await reditelka.zavri();
}
console.log(JSON.stringify(vysledek, null, 2));
process.exit(vysledek.chyby.length ? 1 : 0);
