// Tematický plán: rozloží témata do vyučovacích týdnů podle hodinové dotace
// a školního kalendáře. Témata a jejich rozsah zadává učitel podle ŠVP.

import { vyucovaciTydny } from './datum.js';

// "Název tématu; 8" na každém řádku -> [{ nazev, hodin }]
export function ctiTemata(text) {
  return text
    .split('\n')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const i = r.lastIndexOf(';');
      const nazev = (i >= 0 ? r.slice(0, i) : r).trim();
      const hodin = i >= 0 ? Number(r.slice(i + 1).trim().replace(',', '.')) : NaN;
      return { nazev, hodin };
    });
}

export function rozvrhniTemata(temata, hodinTydne, od, doKdy, kalendar) {
  const chybna = temata.filter((t) => !t.nazev || !Number.isFinite(t.hodin) || t.hodin <= 0);
  if (chybna.length) {
    throw new Error('U každého tématu uveďte počet hodin, například „Lineární rovnice; 8“.');
  }
  // V týdnu zkráceném svátkem ubude hodin úměrně počtu dnů.
  const tydny = vyucovaciTydny(od, doKdy, kalendar).map((t) => ({
    ...t,
    hodin: Math.round((hodinTydne * t.dnu) / 5),
    temata: [],
  }));
  const fronta = temata.map((t) => ({ ...t, zbyva: t.hodin }));
  let i = 0;
  for (const tyden of tydny) {
    let volno = tyden.hodin;
    while (volno > 0 && i < fronta.length) {
      const kus = Math.min(volno, fronta[i].zbyva);
      tyden.temata.push({ nazev: fronta[i].nazev, hodin: kus });
      fronta[i].zbyva -= kus;
      volno -= kus;
      if (fronta[i].zbyva === 0) i += 1;
    }
    tyden.rezerva = volno;
  }
  const potreba = temata.reduce((s, t) => s + t.hodin, 0);
  const kDispozici = tydny.reduce((s, t) => s + t.hodin, 0);
  return {
    tydny,
    potreba,
    kDispozici,
    // Kladné číslo = hodiny navíc (rezerva), záporné = témata se do období nevejdou.
    rozdil: kDispozici - potreba,
    nezarazeno: fronta.filter((t) => t.zbyva > 0).map((t) => ({ nazev: t.nazev, hodin: t.zbyva })),
  };
}
