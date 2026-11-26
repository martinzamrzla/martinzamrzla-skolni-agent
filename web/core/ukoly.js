// Co dnes čeká na koho. Z docházky, klasifikace a termínů podpory sestaví
// seznam věcí k řešení a určí, které role se týkají.

import { priznakyAbsence, souhrnAbsence } from './absence.js';
import { uplnostKlasifikace } from './hodnoceni.js';
import { OPATRENI } from './nastaveni.js';
import { prehledPodpory } from './podpora.js';
import { cesky } from './datum.js';

export function spocitejVse(data, nastaveni, dnes) {
  const souhrny = new Map(data.zaci.map((z) => [z.kod, souhrnAbsence(z, data, nastaveni, dnes)]));
  const klasifikace = uplnostKlasifikace(data, nastaveni, souhrny, dnes);
  const podpora = prehledPodpory(data, nastaveni, dnes);
  return { souhrny, klasifikace, podpora };
}

const tridniTridy = (data, trida) => data.tridy.find((t) => t.trida === trida)?.tridni;
const jmenoZaka = (z) => `${z.prijmeni} ${z.jmeno}`;
const zaku = (n) => (n === 1 ? '1 žák' : n >= 2 && n <= 4 ? `${n} žáci` : `${n} žáků`);

// Každý úkol: { id, modul, zavaznost 1–3, trida, zak, titul, popis, akce, pro }
// pro: seznam příjemců ve tvaru 'reditel', 'zastupce', 'ucitel:KOD'.
export function sestavUkoly(data, nastaveni, dnes, vypocet = spocitejVse(data, nastaveni, dnes)) {
  const ukoly = [];
  const pridej = (u) => ukoly.push({ ...u, id: `${u.akce}:${u.zak ?? ''}:${u.trida ?? ''}:${u.predmet ?? ''}` });

  for (const zak of data.zaci) {
    const s = vypocet.souhrny.get(zak.kod);
    const tridni = `ucitel:${tridniTridy(data, zak.trida)}`;
    const kdo = `${jmenoZaka(zak)}, ${zak.trida}`;

    if (s.vyzva68) {
      pridej({
        modul: 'absence', zavaznost: 3, trida: zak.trida, zak: zak.kod, akce: 'vyzva_68',
        titul: `${kdo}: ${s.souvisla.dnu} dnů bez omluvy v řadě`,
        popis: `Od ${cesky(s.souvisla.od)} do ${cesky(s.souvisla.do)}. Zákon ukládá řediteli písemnou výzvu (§ 68 odst. 2).`,
        pro: ['reditel', 'zastupce', tridni],
      });
    }
    if (s.navrh) {
      const uklada = OPATRENI[s.navrh.druh].uklada;
      pridej({
        modul: 'absence', zavaznost: uklada === 'reditel' ? 3 : 2, trida: zak.trida, zak: zak.kod, akce: 'opatreni',
        titul: `${kdo}: neomluvené hodiny ${s.neomluvene}`,
        popis: `Školní řád předpokládá: ${s.navrh.nazev}.`,
        pro: uklada === 'reditel' ? ['reditel', 'zastupce', tridni] : [tridni, 'zastupce'],
      });
    }
    const presLimit = s.predmety.filter((p) => p.stav === 'prekroceno');
    for (const p of presLimit) {
      pridej({
        modul: 'absence', zavaznost: 3, trida: zak.trida, zak: zak.kod, predmet: p.predmet, akce: 'absence_upozorneni',
        titul: `${kdo}: ${p.predmet} zameškáno ${p.procent.toFixed(0)} %`,
        popis: `Limit ${nastaveni.skolniRad.limitAbsenceProcent} % je překročen. Vyučující může navrhnout hodnocení v náhradním termínu.`,
        pro: [tridni, `ucitel:${p.ucitel}`, 'zastupce'],
      });
    }
    if (!presLimit.length && (s.cekajiciPoLhute > 0 || s.predmety.some((p) => p.stav === 'blizi_se'))) {
      const duvody = priznakyAbsence(s)
        .filter((x) => x.kod === 'omluvenka' || x.kod === 'limit_blizko')
        .map((x) => x.text);
      pridej({
        modul: 'absence', zavaznost: 1, trida: zak.trida, zak: zak.kod, akce: 'absence_upozorneni',
        titul: `${kdo}: docházka k řešení`,
        popis: duvody.join('; ') + '.',
        pro: [tridni],
      });
    }
  }

  for (const u of vypocet.klasifikace) {
    if (u.bezPodkladu > 0) {
      pridej({
        modul: 'hodnoceni', zavaznost: 2, trida: u.trida, predmet: u.predmet, akce: 'doplnit_znamky',
        titul: `${u.predmet} ${u.trida}: málo známek (${zaku(u.bezPodkladu)})`,
        popis: `Nejmenší počet známek pro hodnocení: ${nastaveni.skolniRad.minZnamek}. Uzávěrka ${cesky(nastaveni.skolniRad.uzaverkaKlasifikace)}.`,
        pro: [`ucitel:${u.ucitel}`, 'zastupce'],
      });
    }
  }
  // Žáci, kterým hrozí nedostatečná: jedna zpráva za žáka, i když jde o víc předmětů.
  const ohrozeni = new Map();
  for (const u of vypocet.klasifikace) {
    for (const st of u.stavy.filter((x) => x.hroziNedostatecna)) {
      if (!ohrozeni.has(st.zak)) ohrozeni.set(st.zak, []);
      ohrozeni.get(st.zak).push(st.predmet);
    }
  }
  for (const [kod, predmety] of ohrozeni) {
    const zak = data.zaci.find((z) => z.kod === kod);
    pridej({
      modul: 'hodnoceni', zavaznost: 2, trida: zak.trida, zak: kod, akce: 'prospech',
      titul: `${jmenoZaka(zak)}, ${zak.trida}: hrozí nedostatečná (${predmety.join(', ')})`,
      popis: 'Informujte žáka nebo zákonného zástupce včas před uzavřením klasifikace.',
      pro: [`ucitel:${tridniTridy(data, zak.trida)}`, 'zastupce'],
    });
  }

  for (const p of vypocet.podpora.filter((x) => x.stavTerminu !== 'v_terminu')) {
    const zak = data.zaci.find((z) => z.kod === p.zak);
    const po = p.stavTerminu === 'po_terminu';
    pridej({
      modul: 'plany', zavaznost: po ? 3 : 1, trida: zak.trida, zak: zak.kod, predmet: p.druh, akce: 'podpora',
      titul: `${jmenoZaka(zak)}, ${zak.trida}: ${p.co}`,
      popis: po ? `Termín byl ${cesky(p.termin)}, ${-p.zbyva} dní po lhůtě.` : `Termín ${cesky(p.termin)}, zbývá ${p.zbyva} dní.`,
      pro: ['zastupce', `ucitel:${tridniTridy(data, zak.trida)}`, ...(p.stav === 'ceka_na_zpracovani' ? ['reditel'] : [])],
    });
  }

  return ukoly.sort((a, b) => b.zavaznost - a.zavaznost || a.titul.localeCompare(b.titul, 'cs'));
}

// Úkoly pro přihlášenou osobu. Vedení vidí i úkoly učitelů, aby mohlo hlídat stav.
export function ukolyPro(ukoly, kdo) {
  if (kdo.role === 'reditel') return ukoly.filter((u) => u.pro.includes('reditel'));
  if (kdo.role === 'zastupce') return ukoly.filter((u) => u.pro.includes('zastupce'));
  return ukoly.filter((u) => u.pro.includes(`ucitel:${kdo.kod}`));
}
