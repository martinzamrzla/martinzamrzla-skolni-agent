// Čtení CSV se středníkem (tak exportuje český Excel) a převod na data aplikace.
// Formát souborů popisuje docs/format-dat.md.

export function ctiCsv(text, oddelovac = ';') {
  const radky = [];
  let radek = [];
  let pole = '';
  let vUvozovkach = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i += 1) {
    const z = t[i];
    if (vUvozovkach) {
      if (z === '"' && t[i + 1] === '"') {
        pole += '"';
        i += 1;
      } else if (z === '"') {
        vUvozovkach = false;
      } else {
        pole += z;
      }
    } else if (z === '"') {
      vUvozovkach = true;
    } else if (z === oddelovac) {
      radek.push(pole);
      pole = '';
    } else if (z === '\n' || z === '\r') {
      if (z === '\r' && t[i + 1] === '\n') i += 1;
      radek.push(pole);
      pole = '';
      if (radek.some((p) => p !== '')) radky.push(radek);
      radek = [];
    } else {
      pole += z;
    }
  }
  radek.push(pole);
  if (radek.some((p) => p !== '')) radky.push(radek);
  if (!radky.length) return [];
  const hlavicka = radky[0].map((h) => h.trim());
  return radky.slice(1).map((r) => Object.fromEntries(hlavicka.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const cislo = (s) => Number(String(s).replace(',', '.'));

const POVINNE = {
  zaci: ['kod', 'prijmeni', 'jmeno', 'pohlavi', 'trida', 'narozen'],
  ucitele: ['kod', 'jmeno'],
  tridy: ['trida', 'tridni'],
  uvazky: ['trida', 'predmet', 'ucitel', 'hodin_tydne', 'oduceno'],
  absence: ['zak', 'datum', 'predmet', 'hodin', 'stav'],
  znamky: ['zak', 'predmet', 'datum', 'znamka', 'vaha'],
};

// Převede texty souborů na data. Chybějící sloupec ohlásí srozumitelnou chybou.
export function nactiData(soubory) {
  const tab = {};
  for (const [nazev, text] of Object.entries(soubory)) {
    tab[nazev] = ctiCsv(text);
    const chybi = (POVINNE[nazev] ?? []).filter((s) => tab[nazev].length && !(s in tab[nazev][0]));
    if (chybi.length) {
      throw new Error(`Soubor ${nazev}.csv nemá sloupce: ${chybi.join(', ')}.`);
    }
  }
  for (const nazev of Object.keys(POVINNE)) {
    if (!tab[nazev]) throw new Error(`Chybí soubor ${nazev}.csv.`);
  }
  return {
    zaci: tab.zaci.map((z) => ({
      kod: z.kod,
      prijmeni: z.prijmeni,
      jmeno: z.jmeno,
      pohlavi: z.pohlavi,
      trida: z.trida,
      narozen: z.narozen,
      zastupce: z.zastupce || '',
      emailZastupce: z.email_zastupce || '',
      emailZaka: z.email_zaka || '',
      // A = žák ještě plní povinnou školní docházku (nižší ročníky víceletých gymnázií).
      plniPovinnouDochazku: z.plni_psd === 'A',
    })),
    ucitele: tab.ucitele.map((u) => ({ kod: u.kod, jmeno: u.jmeno, funkce: u.funkce || '' })),
    tridy: tab.tridy.map((t) => ({ trida: t.trida, tridni: t.tridni })),
    uvazky: tab.uvazky.map((u) => ({
      trida: u.trida,
      predmet: u.predmet,
      ucitel: u.ucitel,
      hodinTydne: cislo(u.hodin_tydne),
      oduceno: cislo(u.oduceno),
    })),
    absence: tab.absence.map((a) => ({
      zak: a.zak,
      datum: a.datum,
      predmet: a.predmet,
      hodin: cislo(a.hodin),
      stav: a.stav,
      celyDen: a.cely_den === 'A',
    })),
    znamky: tab.znamky.map((z) => ({
      zak: z.zak,
      predmet: z.predmet,
      datum: z.datum,
      znamka: cislo(z.znamka),
      vaha: cislo(z.vaha),
      tema: z.tema || '',
    })),
    opatreni: (tab.opatreni ?? []).map((o) => ({ zak: o.zak, datum: o.datum, druh: o.druh })),
    podpora: (tab.podpora ?? []).map((p) => ({
      zak: p.zak,
      druh: p.druh,
      stupen: cislo(p.stupen || '1'),
      stav: p.stav,
      od: p.od || '',
      posledniVyhodnoceni: p.posledni_vyhodnoceni || '',
      doporuceniDoruceno: p.doporuceni_doruceno || '',
      duvod: p.duvod || '',
      opatreni: p.opatreni || '',
    })),
  };
}
