// Sestavení návrhu z požadavku. Běží na serveru nad úplnými daty školy,
// takže podpis, adresáty i to, kdo návrh schvaluje, neurčuje prohlížeč.

import { OPATRENI } from './nastaveni.js';
import { ctiTemata, rozvrhniTemata } from './plan.js';
import { dosadZnacky } from './pseudonym.js';
import * as sablony from './zpravy.js';

const PRO_ZAKA = ['absence_upozorneni', 'opatreni', 'vyzva_68', 'prospech', 'pozvanka', 'zapis_jednani', 'plan_podpory'];
export const DRUHY_POZADAVKU = [...PRO_ZAKA, 'zapis_porady', 'podklad_klasifikace', 'tematicky_plan'];

const MAX_POLE = 4000;
const text = (h) => (typeof h === 'string' ? h.slice(0, MAX_POLE) : '');
const datum = (h) => (typeof h === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h) ? h : '');

// pozadavek: { druh, zak?, trida?, predmet?, druhPlanu?, udaje? }
// prostredi: { data, nastaveni, vypocet, kdo }
export function vytvorNavrh(pozadavek, { data, nastaveni, vypocet, kdo }) {
  const { druh } = pozadavek;
  if (!DRUHY_POZADAVKU.includes(druh)) throw new Error('Neznámý druh návrhu.');
  const u = pozadavek.udaje && typeof pozadavek.udaje === 'object' ? pozadavek.udaje : {};
  const ucitel = (kod) => data.ucitele.find((x) => x.kod === kod);
  const reditel = data.ucitele.find((x) => x.funkce === 'reditel');
  const tridni = (trida) => ucitel(data.tridy.find((t) => t.trida === trida)?.tridni);
  // Podpis patří tomu, kdo opatření ukládá, ne tomu, kdo návrh připravil.
  const kontext = (schvaluje, trida) => {
    let podpis = kdo.jmeno;
    if (schvaluje === 'reditel') podpis = reditel?.jmeno ?? podpis;
    else if (schvaluje === 'tridni' && trida) podpis = tridni(trida)?.jmeno ?? podpis;
    return { dnes: vypocet.dnes, rad: nastaveni.skolniRad, podpis, skola: nastaveni.skola.nazev };
  };

  const zak = PRO_ZAKA.includes(druh) ? data.zaci.find((z) => z.kod === pozadavek.zak) : null;
  if (PRO_ZAKA.includes(druh) && !zak) throw new Error('Vyberte žáka, kterého se návrh týká.');
  const souhrn = zak ? vypocet.souhrny.get(zak.kod) : null;

  let n;
  if (druh === 'absence_upozorneni') {
    if (!souhrn.celkem) throw new Error('Žák nemá v tomto pololetí žádnou zameškanou hodinu.');
    n = sablony.upozorneniNaAbsenci(zak, souhrn, kontext('tridni', zak.trida));
  } else if (druh === 'opatreni') {
    if (!souhrn.navrh) throw new Error('Školní řád pro tohoto žáka teď žádné další opatření nepředpokládá.');
    n = sablony.oznameniOpatreni(zak, souhrn, kontext(OPATRENI[souhrn.navrh.druh].uklada, zak.trida));
  } else if (druh === 'vyzva_68') {
    if (!souhrn.vyzva68) throw new Error('Podmínky pro výzvu podle § 68 odst. 2 teď nejsou splněné.');
    n = sablony.vyzvaPodle68(zak, souhrn, kontext('reditel', zak.trida));
  } else if (druh === 'prospech') {
    const stavy = vypocet.klasifikace.flatMap((x) => x.stavy).filter((s) => s.zak === zak.kod && (s.hroziNedostatecna || s.maloPodkladu || s.absencePresLimit));
    if (!stavy.length) throw new Error('U žáka teď není nic k prospěchu, o čem by bylo potřeba informovat.');
    n = sablony.informaceOProspechu(zak, stavy, kontext('tridni', zak.trida));
  } else if (druh === 'pozvanka') {
    n = sablony.pozvanka(zak, { duvod: text(u.duvod), termin: text(u.termin), misto: text(u.misto) }, kontext('tridni', zak.trida));
  } else if (druh === 'zapis_jednani') {
    n = sablony.zapisZJednani(zak, { datum: datum(u.datum), pritomni: text(u.pritomni), duvod: text(u.duvod), prubeh: text(u.prubeh), zavery: text(u.zavery) }, kontext('tridni', zak.trida));
  } else if (druh === 'plan_podpory') {
    const zaznam = data.podpora.find((p) => p.zak === zak.kod && p.druh === pozadavek.druhPlanu);
    if (!zaznam) throw new Error('Žák nemá v datech takový plán podpory.');
    const jeIvp = zaznam.druh === 'IVP';
    const udaje = { druh: zaznam.druh, od: zaznam.od, potreby: zaznam.duvod, metody: zaznam.opatreni.split(';').map((x) => x.trim()).join('\n'), skolniRok: text(u.skolniRok) };
    n = sablony.planPodpory(zak, udaje, kontext(jeIvp ? 'reditel' : 'tridni', zak.trida));
  } else if (druh === 'zapis_porady') {
    const ukoly = (Array.isArray(u.ukoly) ? u.ukoly : []).slice(0, 30).map((x) => ({ co: text(x?.co), kdo: text(x?.kdo), termin: datum(x?.termin) }));
    n = sablony.zapisZPorady({ nazev: text(u.nazev), datum: datum(u.datum), pritomni: text(u.pritomni), body: text(u.body), usneseni: text(u.usneseni), ukoly }, kontext('zastupce'));
  } else {
    const uvazek = vypocet.klasifikace.find((x) => x.trida === pozadavek.trida && x.predmet === pozadavek.predmet);
    if (!uvazek) throw new Error('Takový předmět v této třídě v datech není.');
    const podpis = ucitel(uvazek.ucitel)?.jmeno ?? kdo.jmeno;
    if (druh === 'podklad_klasifikace') {
      const zaci = data.zaci.filter((z) => z.trida === uvazek.trida).sort((a, b) => `${a.prijmeni} ${a.jmeno}`.localeCompare(`${b.prijmeni} ${b.jmeno}`, 'cs'));
      const serazene = zaci.map((z) => uvazek.stavy.find((s) => s.zak === z.kod));
      n = sablony.podkladKeKlasifikaci(uvazek, serazene, data.zaci, { ...kontext('ucitel'), podpis });
    } else {
      const od = datum(u.od);
      const doKdy = datum(u.do);
      if (!od || !doKdy) throw new Error('Vyplňte začátek a konec období.');
      if (od > doKdy) throw new Error('Začátek období je až po jeho konci.');
      const hodinTydne = data.uvazky.find((x) => x.trida === uvazek.trida && x.predmet === uvazek.predmet).hodinTydne;
      const rozvrh = rozvrhniTemata(ctiTemata(text(u.temata)), hodinTydne, od, doKdy, nastaveni.kalendar);
      n = sablony.tematickyPlanText({ predmet: uvazek.predmet, trida: uvazek.trida, od, do: doKdy, hodinTydne }, rozvrh, { ...kontext('ucitel'), podpis });
    }
  }
  return { ...n, text: dosadZnacky(n.sablona, n.hodnoty), kopie: false };
}
