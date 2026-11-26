// Docházka: součty, podíl zameškaných hodin v předmětech, souvislá neomluvená
// nepřítomnost a opatření, které k počtu neomluvených hodin předpokládá školní řád.
// Agent tu jen počítá a upozorňuje. O opatření rozhoduje člověk.

import { rozdilDnu, vyucovaciDny } from './datum.js';
import { OPATRENI, PREDPIS } from './nastaveni.js';

// Rozdělení záznamů podle žáka se počítá jednou pro daná data; u školy
// s několika sty žáky by opakované procházení všech záznamů zdržovalo.
const indexy = new WeakMap();
export function podleZaka(data, tabulka) {
  let i = indexy.get(data);
  if (!i) indexy.set(data, (i = {}));
  if (!i[tabulka] || i[tabulka].delka !== data[tabulka].length) {
    const mapa = new Map();
    for (const r of data[tabulka]) {
      if (!mapa.has(r.zak)) mapa.set(r.zak, []);
      mapa.get(r.zak).push(r);
    }
    i[tabulka] = { mapa, delka: data[tabulka].length };
  }
  return i[tabulka].mapa;
}

// Stavy záznamu: O = omluveno, N = neomluveno, C = čeká na omluvenku.
const ZAVAZNOST_STAVU = { O: 1, C: 2, N: 3 };

export function souhrnAbsence(zak, data, nastaveni, dnes) {
  const zaznamy = (podleZaka(data, 'absence').get(zak.kod) ?? []).filter((a) => a.datum <= dnes);
  const soucet = (stav) => zaznamy.filter((a) => a.stav === stav).reduce((s, a) => s + a.hodin, 0);

  const omluvene = soucet('O');
  const neomluvene = soucet('N');
  const cekajici = soucet('C');
  // Čekající záznamy starší než zákonná lhůta pro doložení důvodů.
  const cekajiciPoLhute = zaznamy
    .filter((a) => a.stav === 'C' && rozdilDnu(a.datum, dnes) > PREDPIS.lhutaOmluvyDny)
    .reduce((s, a) => s + a.hodin, 0);

  const rad = nastaveni.skolniRad;
  const predmety = data.uvazky
    .filter((u) => u.trida === zak.trida)
    .map((u) => {
      const zameskano = zaznamy.filter((a) => a.predmet === u.predmet).reduce((s, a) => s + a.hodin, 0);
      const procent = u.oduceno > 0 ? (zameskano / u.oduceno) * 100 : 0;
      let stav = 'v_poradku';
      if (procent >= rad.limitAbsenceProcent) stav = 'prekroceno';
      else if (procent >= rad.limitAbsenceProcent * rad.pasmoVarovani) stav = 'blizi_se';
      // Kolik hodin ještě může žák zameškat, než limit překročí (při dnešním počtu odučených).
      const rezerva = Math.max(0, Math.ceil((rad.limitAbsenceProcent / 100) * u.oduceno - zameskano));
      return { predmet: u.predmet, ucitel: u.ucitel, zameskano, oduceno: u.oduceno, procent, stav, rezerva };
    });

  const dny = new Map();
  for (const a of zaznamy) {
    const dosud = dny.get(a.datum);
    if (!dosud || ZAVAZNOST_STAVU[a.stav] > ZAVAZNOST_STAVU[dosud]) dny.set(a.datum, a.stav);
  }

  const souvisla = souvislaNeomluvena(zak, data, nastaveni, dnes);
  const ulozena = (podleZaka(data, 'opatreni').get(zak.kod) ?? []).filter((o) => o.datum <= dnes);
  const navrh = navrhOpatreni(neomluvene, ulozena, rad);
  const vyzvaOdeslana = ulozena.some((o) => o.druh === 'vyzva_68');

  return {
    zak: zak.kod,
    omluvene,
    neomluvene,
    cekajici,
    cekajiciPoLhute,
    celkem: omluvene + neomluvene + cekajici,
    predmety,
    dny,
    souvisla,
    ulozena,
    navrh,
    // § 68 odst. 2 se týká žáků, kteří splnili povinnou školní docházku.
    vyzva68: souvisla.dnu >= PREDPIS.dnuSouvisleNeomluvene && !vyzvaOdeslana && !zak.plniPovinnouDochazku,
    vyzvaOdeslana,
  };
}

// Nejdelší řada po sobě jdoucích vyučovacích dnů, kdy žák chyběl celý den bez omluvy.
// Víkendy, svátky a prázdniny řadu nepřerušují ani neprodlužují.
export function souvislaNeomluvena(zak, data, nastaveni, dnes) {
  const neomluveneDny = new Set(
    (podleZaka(data, 'absence').get(zak.kod) ?? [])
      .filter((a) => a.stav === 'N' && a.celyDen && a.datum <= dnes)
      .map((a) => a.datum),
  );
  let nejdelsi = { dnu: 0, od: '', do: '' };
  let bezi = { dnu: 0, od: '', do: '' };
  const dny = vyucovaciDny(nastaveni.kalendar.pololetiOd, dnes, nastaveni.kalendar);
  for (const d of dny) {
    if (neomluveneDny.has(d)) {
      bezi = bezi.dnu ? { dnu: bezi.dnu + 1, od: bezi.od, do: d } : { dnu: 1, od: d, do: d };
      if (bezi.dnu > nejdelsi.dnu) nejdelsi = bezi;
    } else {
      bezi = { dnu: 0, od: '', do: '' };
    }
  }
  const posledniDen = dny[dny.length - 1];
  return { ...nejdelsi, trva: nejdelsi.dnu > 0 && nejdelsi.do === posledniDen };
}

// Opatření podle školního řádu k počtu neomluvených hodin. Vrací null, pokud žák
// už stejné nebo přísnější opatření v pololetí dostal.
export function navrhOpatreni(neomluvene, ulozena, rad) {
  const stupne = [...rad.stupneOpatreni].sort((a, b) => a.odHodin - b.odHodin);
  const stupen = stupne.filter((s) => neomluvene >= s.odHodin).pop();
  if (!stupen) return null;
  const nejvyssiUlozene = Math.max(0, ...ulozena.map((o) => OPATRENI[o.druh]?.poradi ?? 0));
  const info = OPATRENI[stupen.druh];
  if (info.poradi <= nejvyssiUlozene) return null;
  const dalsi = stupne.find((s) => s.odHodin > stupen.odHodin);
  return {
    druh: stupen.druh,
    nazev: info.nazev,
    uklada: info.uklada,
    duvod:
      `Neomluvené hodiny: ${neomluvene}. Školní řád pro pásmo od ${stupen.odHodin}` +
      (dalsi ? ` do ${dalsi.odHodin - 1}` : ' výše') +
      ` hodin předpokládá: ${info.nazev}.`,
  };
}

// Krátké příznaky pro přehledy. Závažnost 3 = řešit hned.
export function priznakyAbsence(souhrn) {
  const p = [];
  if (souhrn.vyzva68) {
    p.push({
      kod: 'vyzva_68',
      zavaznost: 3,
      text: `${souhrn.souvisla.dnu} vyučovacích dnů bez omluvy v řadě`,
    });
  }
  if (souhrn.navrh) {
    p.push({ kod: 'opatreni', zavaznost: souhrn.navrh.uklada === 'reditel' ? 3 : 2, text: `neomluvené hodiny: ${souhrn.neomluvene}` });
  }
  for (const pr of souhrn.predmety) {
    if (pr.stav === 'prekroceno') {
      p.push({ kod: 'limit', zavaznost: 3, text: `${pr.predmet}: ${pr.procent.toFixed(0)} % zameškáno` });
    } else if (pr.stav === 'blizi_se') {
      p.push({ kod: 'limit_blizko', zavaznost: 1, text: `${pr.predmet}: ${pr.procent.toFixed(0)} %, zbývají ${pr.rezerva} h` });
    }
  }
  if (souhrn.cekajiciPoLhute > 0) {
    p.push({ kod: 'omluvenka', zavaznost: 2, text: `${souhrn.cekajiciPoLhute} h bez omluvenky po lhůtě` });
  }
  return p.sort((a, b) => b.zavaznost - a.zavaznost);
}
