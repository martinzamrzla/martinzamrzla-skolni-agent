// Podklady ke klasifikaci. Agent počítá vážený průměr a navrhne stupeň jen tam,
// kde je průměr jednoznačný. Na hraně mezi dvěma stupni nechává rozhodnutí učiteli.

import { podleZaka } from './absence.js';

export function vazenyPrumer(znamky) {
  const vahy = znamky.reduce((s, z) => s + z.vaha, 0);
  if (!vahy) return null;
  return znamky.reduce((s, z) => s + z.znamka * z.vaha, 0) / vahy;
}

export function navrhStupne(prumer, rad) {
  if (prumer == null) return { stupen: null, naHrane: false, moznosti: [] };
  const zaklad = Math.floor(prumer);
  const zlomek = prumer - zaklad;
  if (zaklad >= 5) return { stupen: 5, naHrane: false, moznosti: [5] };
  // Malá tolerance kvůli zaokrouhlování desetinných čísel (2,4 není 2,3999…).
  const e = 1e-9;
  if (zlomek < rad.hranaOd - e) return { stupen: zaklad, naHrane: false, moznosti: [zaklad] };
  if (zlomek > rad.hranaDo + e) return { stupen: zaklad + 1, naHrane: false, moznosti: [zaklad + 1] };
  return { stupen: null, naHrane: true, moznosti: [zaklad, zaklad + 1] };
}

// Stav jednoho žáka v jednom předmětu. absencePredmetu je řádek ze souhrnu absence.
export function klasifikaceZaka(zak, predmet, data, nastaveni, absencePredmetu, dnes) {
  const rad = nastaveni.skolniRad;
  const znamky = (podleZaka(data, 'znamky').get(zak.kod) ?? []).filter((z) => z.predmet === predmet && z.datum <= dnes);
  const prumer = vazenyPrumer(znamky);
  const navrh = navrhStupne(prumer, rad);
  const maloPodkladu = znamky.length < rad.minZnamek;
  const absencePresLimit = absencePredmetu?.stav === 'prekroceno';
  const hroziNedostatecna = prumer != null && prumer >= rad.hroziNedostatecnaOd;
  let stav = 'jasne';
  if (maloPodkladu || absencePresLimit) stav = 'nelze_hodnotit';
  else if (navrh.naHrane) stav = 'na_hrane';
  return {
    zak: zak.kod,
    predmet,
    pocet: znamky.length,
    prumer,
    navrh,
    maloPodkladu,
    absencePresLimit,
    hroziNedostatecna,
    stav,
  };
}

// Přehled za všechny úvazky: kde chybí podklady, kolik žáků je na hraně.
// souhrnyAbsence: Map kód žáka -> souhrn z absence.js.
export function uplnostKlasifikace(data, nastaveni, souhrnyAbsence, dnes) {
  return data.uvazky.map((u) => {
    const zaci = data.zaci.filter((z) => z.trida === u.trida);
    const stavy = zaci.map((z) => {
      const abs = souhrnyAbsence.get(z.kod)?.predmety.find((p) => p.predmet === u.predmet);
      return klasifikaceZaka(z, u.predmet, data, nastaveni, abs, dnes);
    });
    return {
      trida: u.trida,
      predmet: u.predmet,
      ucitel: u.ucitel,
      zaku: zaci.length,
      bezPodkladu: stavy.filter((s) => s.maloPodkladu).length,
      absencePresLimit: stavy.filter((s) => s.absencePresLimit).length,
      naHrane: stavy.filter((s) => s.stav === 'na_hrane').length,
      hroziNedostatecna: stavy.filter((s) => s.hroziNedostatecna).length,
      stavy,
    };
  });
}

export const formatPrumeru = (p) => (p == null ? 'bez známek' : p.toFixed(2).replace('.', ','));
