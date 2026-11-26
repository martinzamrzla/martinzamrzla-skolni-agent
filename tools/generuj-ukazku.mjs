// Vytvoří ukázková data smyšleného gymnázia. Všechna jména jsou vymyšlená.
// Spuštění: node tools/generuj-ukazku.mjs
// Výstup: data/ukazka/*.csv a web/data/ukazka.js (stejné soubory zabalené pro prohlížeč).
// Generátor je deterministický: stejný vstup dá vždy stejná data.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plusDny, vyucovaciDny, den } from '../web/core/datum.js';
import { VYCHOZI_NASTAVENI } from '../web/core/nastaveni.js';

const KOREN = join(dirname(fileURLToPath(import.meta.url)), '..');
const KAL = VYCHOZI_NASTAVENI.kalendar;
const DNES = KAL.dnes;

function nahoda(seminko) {
  let a = seminko >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = nahoda(20261126);
const cele = (od, doKdy) => od + Math.floor(rnd() * (doKdy - od + 1));
const vyber = (pole) => pole[Math.floor(rnd() * pole.length)];
const zamichej = (pole) => {
  const p = [...pole];
  for (let i = p.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
};

const JMENA_M = ['Adam', 'Matěj', 'Vojtěch', 'Filip', 'Daniel', 'Šimon', 'Tadeáš', 'Dominik', 'Kryštof', 'Štěpán', 'Vít', 'Radim', 'Hynek', 'Oldřich', 'Bořek', 'Lukáš', 'Michal', 'David', 'Jáchym', 'Robin'];
const JMENA_Z = ['Tereza', 'Karolína', 'Barbora', 'Nela', 'Klára', 'Veronika', 'Adéla', 'Kristýna', 'Magdaléna', 'Zuzana', 'Julie', 'Stela', 'Dorota', 'Ema', 'Sofie', 'Linda', 'Simona', 'Viktorie', 'Amálie', 'Hedvika'];
const RODICE_M = ['Roman', 'Libor', 'Zbyněk', 'Aleš', 'Vlastimil', 'Karel', 'Miroslav', 'Jaroslav'];
const RODICE_Z = ['Ivana', 'Renata', 'Dagmar', 'Šárka', 'Blanka', 'Monika', 'Hana', 'Lenka'];
const PRIJMENI = [
  ['Dvořáček', 'Dvořáčková'], ['Hrubeš', 'Hrubešová'], ['Kadlec', 'Kadlecová'], ['Linhart', 'Linhartová'],
  ['Mareš', 'Marešová'], ['Nedoma', 'Nedomová'], ['Opletal', 'Opletalová'], ['Pospíšil', 'Pospíšilová'],
  ['Rybář', 'Rybářová'], ['Slanina', 'Slaninová'], ['Tichý', 'Tichá'], ['Vaněk', 'Vaňková'],
  ['Zelenka', 'Zelenková'], ['Bureš', 'Burešová'], ['Čermák', 'Čermáková'], ['Doležal', 'Doležalová'],
  ['Hanák', 'Hanáková'], ['Jelínek', 'Jelínková'], ['Krejčí', 'Krejčí'], ['Macek', 'Macková'],
  ['Navrátil', 'Navrátilová'], ['Pešek', 'Pešková'], ['Růžička', 'Růžičková'], ['Soukup', 'Soukupová'],
  ['Šafář', 'Šafářová'], ['Toman', 'Tomanová'], ['Vacek', 'Vacková'], ['Žák', 'Žáková'],
  ['Bartoš', 'Bartošová'], ['Holub', 'Holubová'], ['Klíma', 'Klímová'], ['Matoušek', 'Matoušková'],
];

const UCITELE = [
  { kod: 'U01', jmeno: 'Mgr. Alena Kovářová', funkce: 'reditel' },
  { kod: 'U02', jmeno: 'Mgr. Tomáš Beran', funkce: 'zastupce' },
  { kod: 'U03', jmeno: 'Mgr. Jana Horáková', funkce: '' },
  { kod: 'U04', jmeno: 'Mgr. Petr Vlček', funkce: '' },
  { kod: 'U05', jmeno: 'Mgr. Lucie Sedláčková', funkce: '' },
  { kod: 'U06', jmeno: 'Mgr. Ondřej Fiala', funkce: '' },
  { kod: 'U07', jmeno: 'Mgr. Eva Marková', funkce: '' },
  { kod: 'U08', jmeno: 'Mgr. Radek Urban', funkce: '' },
];
const TRIDY = [
  { trida: '1.A', tridni: 'U05', zaku: 20, rocnikNarozeni: 2010 },
  { trida: '2.B', tridni: 'U03', zaku: 24, rocnikNarozeni: 2009 },
  { trida: '3.A', tridni: 'U06', zaku: 22, rocnikNarozeni: 2008 },
  { trida: '4.A', tridni: 'U04', zaku: 20, rocnikNarozeni: 2007 },
];
const PREDMETY = [
  { predmet: 'Český jazyk', hodin: 4, ucitel: () => 'U03' },
  { predmet: 'Anglický jazyk', hodin: 4, ucitel: () => 'U05' },
  { predmet: 'Matematika', hodin: 4, ucitel: () => 'U04' },
  { predmet: 'Fyzika', hodin: 2, ucitel: () => 'U06' },
  { predmet: 'Biologie', hodin: 2, ucitel: () => 'U07' },
  { predmet: 'Dějepis', hodin: 2, ucitel: () => 'U02' },
  { predmet: 'Základy společenských věd', hodin: 2, ucitel: (t) => (t === '4.A' ? 'U01' : 'U08') },
];
const TEMATA = {
  'Český jazyk': ['slohová práce', 'pravopisný test', 'literární rozbor', 'čtenářský deník', 'ústní zkoušení'],
  'Anglický jazyk': ['slovní zásoba', 'gramatický test', 'poslech', 'ústní projev', 'písemná práce'],
  Matematika: ['čtvrtletní práce', 'desetiminutovka', 'domácí úkol', 'ústní zkoušení', 'tematický test'],
  Fyzika: ['laboratorní práce', 'test', 'ústní zkoušení', 'referát'],
  Biologie: ['test', 'poznávačka', 'ústní zkoušení', 'referát'],
  Dějepis: ['test', 'ústní zkoušení', 'práce s prameny', 'referát'],
  'Základy společenských věd': ['test', 'esej', 'prezentace', 'ústní zkoušení'],
};

// Rozvrh: 20 hodin týdně, 4 denně. Pro každou třídu jiné pořadí.
function rozvrhTridy() {
  const hodiny = zamichej(PREDMETY.flatMap((p) => Array(p.hodin).fill(p.predmet)));
  return [0, 1, 2, 3, 4].map((d) => hodiny.slice(d * 4, d * 4 + 4));
}

const DNY = vyucovaciDny(KAL.pololetiOd, DNES, KAL);
const denTydne = (s) => (den(s).getUTCDay() + 6) % 7;

const zaci = [];
const absence = [];
const znamky = [];
const opatreni = [];
const podpora = [];
const uvazky = [];
const rozvrhy = {};
const pouzitaJmena = new Set();
let poradi = 0;

const bezDiakritiky = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function novyZak(trida, rocnik, jmenaVTride) {
  for (;;) {
    const zena = rnd() < 0.5;
    const jmeno = vyber(zena ? JMENA_Z : JMENA_M);
    const par = vyber(PRIJMENI);
    const prijmeni = zena ? par[1] : par[0];
    if (pouzitaJmena.has(`${jmeno} ${prijmeni}`) || jmenaVTride.has(jmeno)) continue;
    jmenaVTride.add(jmeno);
    pouzitaJmena.add(`${jmeno} ${prijmeni}`);
    poradi += 1;
    // Školní ročník: narození od září daného roku do srpna následujícího.
    const mesicPosun = cele(0, 11);
    const rok = mesicPosun < 4 ? rocnik : rocnik + 1;
    const mesic = ((8 + mesicPosun) % 12) + 1;
    const narozen = `${rok}-${String(mesic).padStart(2, '0')}-${String(cele(1, 28)).padStart(2, '0')}`;
    const matka = rnd() < 0.6;
    const zastupce = `${vyber(matka ? RODICE_Z : RODICE_M)} ${matka ? par[1] : par[0]}`;
    return {
      kod: `Z${String(poradi).padStart(3, '0')}`,
      prijmeni,
      jmeno,
      pohlavi: zena ? 'Ž' : 'M',
      trida,
      narozen,
      zastupce,
      email_zastupce: `${bezDiakritiky(zastupce).replace(' ', '.')}@rodice.example`,
      email_zaka: `${bezDiakritiky(`${jmeno}.${prijmeni}`)}@zaci.example`,
      plni_psd: 'N',
    };
  }
}

function zapisDen(zak, datum, stav) {
  const hodiny = rozvrhy[zak.trida][denTydne(datum)];
  const pocty = new Map();
  for (const p of hodiny) pocty.set(p, (pocty.get(p) ?? 0) + 1);
  for (const [predmet, hodin] of pocty) absence.push({ zak: zak.kod, datum, predmet, hodin, stav, cely_den: 'A' });
}
function zapisHodinu(zak, datum, predmet, stav) {
  absence.push({ zak: zak.kod, datum, predmet, hodin: 1, stav, cely_den: 'N' });
}
// Den, kdy má třída daný předmět a žák v ten den ještě absenci nemá.
function volnyDenSPredmetem(zak, predmet, doKdy = DNES) {
  const kandidati = zamichej(DNY).filter(
    (d) => d <= doKdy && rozvrhy[zak.trida][denTydne(d)].includes(predmet) && !absence.some((a) => a.zak === zak.kod && a.datum === d),
  );
  return kandidati[0];
}
function volneDny(zak, pocet, od = KAL.pololetiOd, doKdy = DNES) {
  const kandidati = DNY.filter((d) => d >= od && d <= doKdy && !absence.some((a) => a.zak === zak.kod && a.datum === d));
  const start = cele(0, Math.max(0, kandidati.length - pocet));
  return kandidati.slice(start, start + pocet);
}

function znamkyZaka(zak, predmet, uroven, pocet) {
  const temata = TEMATA[predmet];
  for (let i = 0; i < pocet; i += 1) {
    const z = Math.min(5, Math.max(1, Math.round(uroven + (rnd() - 0.5) * 2.2)));
    znamky.push({ zak: zak.kod, predmet, datum: vyber(DNY), znamka: z, vaha: vyber([1, 1, 2, 2, 3]), tema: vyber(temata) });
  }
}
function presneZnamky(zak, predmet, seznam) {
  for (const [znamka, vaha] of seznam) {
    znamky.push({ zak: zak.kod, predmet, datum: vyber(DNY), znamka, vaha, tema: vyber(TEMATA[predmet]) });
  }
}

for (const t of TRIDY) {
  rozvrhy[t.trida] = rozvrhTridy();
  for (const p of PREDMETY) {
    const oduceno = DNY.reduce((s, d) => s + rozvrhy[t.trida][denTydne(d)].filter((x) => x === p.predmet).length, 0);
    uvazky.push({ trida: t.trida, predmet: p.predmet, ucitel: p.ucitel(t.trida), hodin_tydne: p.hodin, oduceno });
  }
  const jmenaVTride = new Set();
  const tridaZaci = Array.from({ length: t.zaku }, () => novyZak(t.trida, t.rocnikNarozeni, jmenaVTride));
  tridaZaci.sort((a, b) => a.prijmeni.localeCompare(b.prijmeni, 'cs'));
  zaci.push(...tridaZaci);

  tridaZaci.forEach((zak, i) => {
    const uroven = 1.4 + rnd() * 2.1;
    const pribeh = `${t.trida}/${i}`;

    // Běžná omluvená nepřítomnost: několik krátkých nemocí.
    const epizod = cele(0, 3);
    for (let e = 0; e < epizod; e += 1) {
      for (const d of volneDny(zak, cele(1, 3), KAL.pololetiOd, plusDny(DNES, -6))) zapisDen(zak, d, 'O');
    }
    // Čerstvá nepřítomnost, na kterou ještě běží lhůta pro omluvenku.
    if (rnd() < 0.12) for (const d of volneDny(zak, 1, plusDny(DNES, -2), DNES)) zapisDen(zak, d, 'C');

    // Známky. Výjimky pro vybrané žáky níže.
    for (const p of PREDMETY) {
      if (t.trida === '3.A' && p.predmet === 'Fyzika') {
        // Vyučující fyziky ve 3.A zatím zapsal jen jednu nebo dvě známky.
        znamkyZaka(zak, p.predmet, uroven, cele(1, 2));
      } else if (pribeh === '2.B/6' && p.predmet === 'Matematika') {
        presneZnamky(zak, p.predmet, [[5, 3], [4, 1], [5, 2], [5, 2], [4, 2]]);
      } else if (pribeh === '2.B/7' && p.predmet === 'Český jazyk') {
        presneZnamky(zak, p.predmet, [[2, 2], [3, 2], [2, 1], [3, 1]]);
      } else if (pribeh === '2.B/8' && p.predmet === 'Anglický jazyk') {
        znamkyZaka(zak, p.predmet, uroven, 2);
      } else {
        znamkyZaka(zak, p.predmet, uroven, cele(4, 6));
      }
    }

    // Připravené situace, na kterých je vidět, co agent hlídá.
    if (pribeh === '2.B/0') {
      // 11 neomluvených hodin, už má napomenutí třídního učitele.
      for (const d of volneDny(zak, 2, '2026-10-12', '2026-10-23')) zapisDen(zak, d, 'N');
      for (const pr of ['Fyzika', 'Dějepis', 'Biologie']) zapisHodinu(zak, volnyDenSPredmetem(zak, pr), pr, 'N');
      opatreni.push({ zak: zak.kod, datum: '2026-10-06', druh: 'napomenuti_tu' });
    }
    if (pribeh === '2.B/1') {
      for (let k = 0; k < 6; k += 1) zapisHodinu(zak, volnyDenSPredmetem(zak, 'Fyzika'), 'Fyzika', 'O');
    }
    if (pribeh === '2.B/2') {
      for (let k = 0; k < 9; k += 1) zapisHodinu(zak, volnyDenSPredmetem(zak, 'Matematika'), 'Matematika', 'O');
    }
    if (pribeh === '2.B/3') {
      zapisDen(zak, volneDny(zak, 1, '2026-11-12', '2026-11-16')[0], 'C');
      zapisHodinu(zak, volnyDenSPredmetem(zak, 'Dějepis', '2026-11-13'), 'Dějepis', 'C');
    }
    if (pribeh === '2.B/4') {
      for (const pr of ['Matematika', 'Biologie']) zapisHodinu(zak, volnyDenSPredmetem(zak, pr), pr, 'N');
    }
    if (pribeh === '2.B/5') {
      zapisDen(zak, volneDny(zak, 1, '2026-11-02', '2026-11-13')[0], 'N');
    }
    if (pribeh === '2.B/8') {
      // Dlouhá omluvená nemoc.
      for (const d of volneDny(zak, 12, '2026-10-01', '2026-11-13')) zapisDen(zak, d, 'O');
    }
    if (pribeh === '4.A/0') {
      // Zletilý žák, šest vyučovacích dnů v řadě bez omluvy.
      for (const d of ['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25']) {
        for (let k = absence.length - 1; k >= 0; k -= 1) {
          if (absence[k].zak === zak.kod && absence[k].datum === d) absence.splice(k, 1);
        }
        zapisDen(zak, d, 'N');
      }
      zak.narozen = '2007-10-14';
    }

    if (pribeh === '2.B/9') podpora.push({ zak: zak.kod, druh: 'IVP', stupen: 3, stav: 'platny', od: '2025-12-10', posledni_vyhodnoceni: '', doporuceni_doruceno: '2025-11-20', duvod: 'specifická porucha učení', opatreni: 'delší čas na písemné práce; ústní ověřování' });
    if (pribeh === '2.B/10') podpora.push({ zak: zak.kod, druh: 'PLPP', stupen: 1, stav: 'platny', od: '2026-06-01', posledni_vyhodnoceni: '', doporuceni_doruceno: '', duvod: 'obtíže se soustředěním', opatreni: 'kratší úseky práce; kontrola porozumění zadání' });
    if (pribeh === '3.A/2') podpora.push({ zak: zak.kod, druh: 'IVP', stupen: 2, stav: 'platny', od: '2025-11-03', posledni_vyhodnoceni: '', doporuceni_doruceno: '2025-10-10', duvod: 'mimořádné nadání v matematice', opatreni: 'rozšiřující učivo; účast na olympiádách' });
    if (pribeh === '1.A/3') podpora.push({ zak: zak.kod, druh: 'PLPP', stupen: 1, stav: 'platny', od: '2026-09-14', posledni_vyhodnoceni: '', doporuceni_doruceno: '', duvod: 'adaptační obtíže po přechodu ze základní školy', opatreni: 'pravidelné konzultace s třídním učitelem' });
    if (pribeh === '1.A/8') podpora.push({ zak: zak.kod, druh: 'IVP', stupen: 3, stav: 'ceka_na_zpracovani', od: '', posledni_vyhodnoceni: '', doporuceni_doruceno: '2026-11-06', duvod: 'sluchové postižení', opatreni: 'podle doporučení poradenského zařízení' });
    if (pribeh === '4.A/4') podpora.push({ zak: zak.kod, druh: 'IVP', stupen: 2, stav: 'platny', od: '2026-03-02', posledni_vyhodnoceni: '', doporuceni_doruceno: '2026-02-10', duvod: 'vrcholový sport', opatreni: 'úprava termínů zkoušení; individuální konzultace' });
  });
}

const tridy = TRIDY.map((t) => ({ trida: t.trida, tridni: t.tridni }));

function csv(radky, sloupce) {
  const pole = (h) => {
    const s = String(h ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [sloupce.join(';'), ...radky.map((r) => sloupce.map((s) => pole(r[s])).join(';'))].join('\n') + '\n';
}

absence.sort((a, b) => a.zak.localeCompare(b.zak) || a.datum.localeCompare(b.datum));
znamky.sort((a, b) => a.zak.localeCompare(b.zak) || a.predmet.localeCompare(b.predmet, 'cs') || a.datum.localeCompare(b.datum));

const soubory = {
  zaci: csv(zaci, ['kod', 'prijmeni', 'jmeno', 'pohlavi', 'trida', 'narozen', 'zastupce', 'email_zastupce', 'email_zaka', 'plni_psd']),
  ucitele: csv(UCITELE, ['kod', 'jmeno', 'funkce']),
  tridy: csv(tridy, ['trida', 'tridni']),
  uvazky: csv(uvazky, ['trida', 'predmet', 'ucitel', 'hodin_tydne', 'oduceno']),
  absence: csv(absence, ['zak', 'datum', 'predmet', 'hodin', 'stav', 'cely_den']),
  znamky: csv(znamky, ['zak', 'predmet', 'datum', 'znamka', 'vaha', 'tema']),
  opatreni: csv(opatreni, ['zak', 'datum', 'druh']),
  podpora: csv(podpora, ['zak', 'druh', 'stupen', 'stav', 'od', 'posledni_vyhodnoceni', 'doporuceni_doruceno', 'duvod', 'opatreni']),
};

mkdirSync(join(KOREN, 'data/ukazka'), { recursive: true });
mkdirSync(join(KOREN, 'web/data'), { recursive: true });
for (const [nazev, text] of Object.entries(soubory)) writeFileSync(join(KOREN, 'data/ukazka', `${nazev}.csv`), text);
writeFileSync(
  join(KOREN, 'web/data/ukazka.js'),
  `// Vygenerováno skriptem tools/generuj-ukazku.mjs. Neupravujte ručně.\n// Smyšlená škola, smyšlená jména.\nexport const UKAZKA = ${JSON.stringify(soubory, null, 1)};\n`,
);
console.log(`žáků ${zaci.length}, absencí ${absence.length}, známek ${znamky.length}, podpora ${podpora.length}`);
