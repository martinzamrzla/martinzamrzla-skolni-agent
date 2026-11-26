// Šablony zpráv a dokumentů. Každá vrací text se značkami ([ZAK], [TRIDA], …),
// hodnoty značek a podklady. Jména se do textu dosazují až v prohlížeči;
// jazykový model dostane jen text se značkami.
//
// Jména se v šablonách neskloňují: stojí vždy samostatně za dvojtečkou.

import { adresati } from './adresat.js';
import { cesky, plusDny } from './datum.js';
import { formatPrumeru } from './hodnoceni.js';
import { OPATRENI, PREDPIS } from './nastaveni.js';

const hodinGen = (n) => (n === 1 ? '1 hodiny' : `${n} hodin`);
const zakSlovo = (zak) => (zak.pohlavi === 'Ž' ? 'žákyně' : 'žák');
const procenta = (p) => `${Math.round(p)} %`;

function zaklad(zak, kontext) {
  return {
    zak: zak.kod,
    trida: zak.trida,
    hodnoty: {
      ZAK: `${zak.jmeno} ${zak.prijmeni}`,
      TRIDA: zak.trida,
      UCITEL: kontext.podpis,
      SKOLA: kontext.skola,
    },
  };
}

export function upozorneniNaAbsenci(zak, souhrn, kontext) {
  const { dnes, rad } = kontext;
  const odstavce = [
    'Dobrý den,',
    `píšu kvůli docházce: [ZAK], třída [TRIDA].`,
    `Stav k ${cesky(dnes)} za toto pololetí: zameškáno celkem ${souhrn.celkem} h, ` +
      `z toho neomluveno ${souhrn.neomluvene} h a zatím bez omluvenky ${souhrn.cekajici} h.`,
  ];
  const problemove = souhrn.predmety.filter((p) => p.stav !== 'v_poradku');
  for (const p of problemove) {
    odstavce.push(
      `Předmět ${p.predmet}: zameškáno ${procenta(p.procent)} odučených hodin. ` +
        `Při ${rad.limitAbsenceProcent} % může vyučující podle školního řádu navrhnout hodnocení v náhradním termínu.`,
    );
  }
  if (souhrn.cekajiciPoLhute > 0) {
    odstavce.push(
      `Důvody nepřítomnosti je potřeba doložit do ${PREDPIS.lhutaOmluvyDny} kalendářních dnů od jejího začátku. ` +
        `U ${hodinGen(souhrn.cekajiciPoLhute)} tato lhůta uplynula. Prosím o doložení důvodů.`,
    );
  }
  odstavce.push(`Prosím o odpověď do ${cesky(plusDny(dnes, 7))}. Situaci můžeme probrat i osobně.`);
  odstavce.push('S pozdravem\n[UCITEL]');
  return {
    ...zaklad(zak, kontext),
    druh: 'absence_upozorneni',
    nazev: 'Upozornění na absenci',
    predmetZpravy: 'Docházka – prosím o reakci',
    sablona: odstavce.join('\n\n'),
    kanal: 'zpráva v Komens',
    schvaluje: 'tridni',
    adresat: adresati(zak, 'absence_upozorneni', dnes),
    zdroj: '§ 67 odst. 1 školského zákona; školní řád',
    fakta: {
      zletily: adresati(zak, 'absence_upozorneni', dnes).zletily,
      celkem: souhrn.celkem,
      neomluvene: souhrn.neomluvene,
      cekajici: souhrn.cekajici,
      predmety: problemove.map((p) => ({ predmet: p.predmet, procent: Math.round(p.procent) })),
    },
  };
}

export function oznameniOpatreni(zak, souhrn, kontext) {
  const { dnes } = kontext;
  const navrh = souhrn.navrh;
  const info = OPATRENI[navrh.druh];
  const jednani = navrh.druh === 'jednani_vylouceni';
  const odstavce = jednani
    ? [
        'Dobrý den,',
        `zvu Vás na jednání s ředitelem školy. Týká se: [ZAK], třída [TRIDA].`,
        `Důvod: ${souhrn.neomluvene} neomluvených hodin v tomto pololetí (stav k ${cesky(dnes)}). ` +
          'Školní řád při tomto počtu ukládá projednání s ředitelem školy. Ředitel může zvážit i podmíněné vyloučení; ' +
          'o něm by rozhodoval až ve správním řízení.',
        'Termín a místo jednání: (doplňte).',
        'S pozdravem\n[UCITEL]',
      ]
    : [
        'Dobrý den,',
        `oznamuji uložení výchovného opatření: ${info.nazev}. Týká se: [ZAK], třída [TRIDA].`,
        `Důvod: ${souhrn.neomluvene} neomluvených hodin v tomto pololetí (stav k ${cesky(dnes)}). ` +
          'Opatření ukládám podle pravidel školního řádu.',
        'Pokud s důvody nesouhlasíte nebo je chcete doplnit, ozvěte se mi prosím.',
        'S pozdravem\n[UCITEL]',
      ];
  return {
    ...zaklad(zak, kontext),
    druh: 'opatreni',
    nazev: jednani ? 'Pozvánka k jednání s ředitelem' : `Oznámení: ${info.nazev}`,
    predmetZpravy: jednani ? 'Pozvánka k jednání s ředitelem školy' : `Výchovné opatření – ${info.nazev}`,
    sablona: odstavce.join('\n\n'),
    kanal: 'zpráva v Komens a zápis do dokumentace žáka',
    schvaluje: info.uklada,
    opatreni: navrh.druh,
    adresat: adresati(zak, 'opatreni', dnes),
    zdroj: jednani ? '§ 31 školského zákona; školní řád' : '§ 10 vyhlášky č. 13/2005 Sb.; školní řád',
    fakta: { neomluvene: souhrn.neomluvene, opatreni: info.nazev },
  };
}

export function vyzvaPodle68(zak, souhrn, kontext) {
  const { dnes } = kontext;
  const s = souhrn.souvisla;
  const odstavce = [
    'Výzva k doložení důvodů nepřítomnosti',
    `[ZAK], ${zakSlovo(zak)} třídy [TRIDA], se od ${cesky(s.od)} do ${cesky(s.do)} neúčastní vyučování ` +
      `(${s.dnu} vyučovacích dnů) a nepřítomnost není omluvena.`,
    'Podle § 68 odst. 2 školského zákona Vás vyzývám k neprodlenému doložení důvodů nepřítomnosti.',
    `Pokud ${zakSlovo(zak)} do ${PREDPIS.lhutaVyzvyDny} dnů od doručení této výzvy do školy nenastoupí nebo nebudou doloženy ` +
      'důvody nepřítomnosti, posuzuje se, jako by vzdělávání zanechal posledním dnem této lhůty. ' +
      'Tímto dnem by přestal být žákem školy.',
    `[SKOLA], ${cesky(dnes)}\n[UCITEL]`,
  ];
  return {
    ...zaklad(zak, kontext),
    druh: 'vyzva_68',
    nazev: 'Výzva ředitele podle § 68 odst. 2',
    predmetZpravy: 'Výzva k doložení důvodů nepřítomnosti',
    sablona: odstavce.join('\n\n'),
    kanal: 'doporučený dopis nebo datová schránka',
    schvaluje: 'reditel',
    adresat: adresati(zak, 'vyzva_68', dnes),
    zdroj: '§ 68 odst. 2 školského zákona',
    fakta: { dnu: s.dnu },
    // Právní text se nemění; formulace od AI se u něj nenabízí.
    bezAi: true,
  };
}

export function informaceOProspechu(zak, klasifikace, kontext) {
  const { dnes, rad } = kontext;
  const odstavce = ['Dobrý den,', 'posílám informaci o prospěchu: [ZAK], třída [TRIDA].'];
  for (const k of klasifikace) {
    const duvody = [];
    if (k.hroziNedostatecna) duvody.push('při tomto průměru hrozí na konci pololetí nedostatečná');
    if (k.maloPodkladu) duvody.push(`chybí známky, nejmenší počet pro hodnocení je ${rad.minZnamek}`);
    if (k.absencePresLimit) duvody.push('kvůli absenci hrozí hodnocení v náhradním termínu');
    odstavce.push(
      `Předmět ${k.predmet}: průměr ${formatPrumeru(k.prumer)} (počet známek: ${k.pocet})` +
        (duvody.length ? `; ${duvody.join('; ')}.` : '.'),
    );
  }
  odstavce.push(
    `Klasifikace za pololetí se uzavírá ${cesky(rad.uzaverkaKlasifikace)}. ` +
      'Doporučuji domluvit se s vyučujícími na možnosti opravy. Podrobnosti upřesním na požádání.',
  );
  odstavce.push('S pozdravem\n[UCITEL]');
  return {
    ...zaklad(zak, kontext),
    druh: 'prospech',
    nazev: 'Informace o prospěchu',
    predmetZpravy: 'Prospěch před uzavřením pololetí',
    sablona: odstavce.join('\n\n'),
    kanal: 'zpráva v Komens',
    schvaluje: 'tridni',
    adresat: adresati(zak, 'prospech', dnes),
    zdroj: '§ 21 školského zákona (právo na informace o průběhu a výsledcích vzdělávání)',
    fakta: {
      predmety: klasifikace.map((k) => ({
        predmet: k.predmet,
        prumer: k.prumer == null ? null : Number(k.prumer.toFixed(2)),
        pocet: k.pocet,
        hroziNedostatecna: k.hroziNedostatecna,
      })),
    },
  };
}

export function pozvanka(zak, udaje, kontext) {
  const odstavce = [
    'Dobrý den,',
    'zvu Vás na jednání ve škole. Týká se: [ZAK], třída [TRIDA].',
    `Důvod: ${udaje.duvod || '(doplňte)'}`,
    `Termín: ${udaje.termin || '(doplňte)'}\nMísto: ${udaje.misto || '(doplňte)'}`,
    'Pokud Vám termín nevyhovuje, navrhněte prosím jiný.',
    'S pozdravem\n[UCITEL]',
  ];
  return {
    ...zaklad(zak, kontext),
    druh: 'pozvanka',
    nazev: 'Pozvánka k jednání',
    predmetZpravy: 'Pozvánka k jednání ve škole',
    sablona: odstavce.join('\n\n'),
    kanal: 'zpráva v Komens',
    schvaluje: 'tridni',
    adresat: adresati(zak, 'pozvanka', kontext.dnes),
    zdroj: '§ 22 školského zákona',
    fakta: {},
    volnyText: [udaje.duvod, udaje.misto].filter(Boolean),
  };
}

const odrazky = (text) =>
  (text || '')
    .split('\n')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => `– ${r}`)
    .join('\n') || '– (doplňte)';

export function zapisZJednani(zak, udaje, kontext) {
  const casti = [
    'Zápis z jednání',
    `Datum: ${udaje.datum ? cesky(udaje.datum) : cesky(kontext.dnes)}\nTýká se: [ZAK], třída [TRIDA]\nPřítomni: ${udaje.pritomni || '(doplňte)'}`,
    `Důvod jednání:\n${odrazky(udaje.duvod)}`,
    `Průběh:\n${odrazky(udaje.prubeh)}`,
    `Závěry a dohodnuté kroky:\n${odrazky(udaje.zavery)}`,
    'Účastníci svým podpisem potvrzují, že byli se zápisem seznámeni.',
    `Zapsal: [UCITEL]`,
  ];
  return {
    ...zaklad(zak, kontext),
    druh: 'zapis_jednani',
    nazev: 'Zápis z jednání',
    predmetZpravy: 'Zápis z jednání',
    sablona: casti.join('\n\n'),
    kanal: 'dokument k podpisu, založit do dokumentace žáka',
    schvaluje: 'tridni',
    adresat: null,
    zdroj: 'školní řád; dokumentace školy',
    fakta: {},
    volnyText: [udaje.pritomni, udaje.duvod, udaje.prubeh, udaje.zavery].filter(Boolean),
  };
}

export function zapisZPorady(udaje, kontext) {
  const ukoly = (udaje.ukoly || [])
    .filter((u) => u.co)
    .map((u) => `– ${u.co} (${u.kdo || 'bez odpovědné osoby'}, do ${u.termin ? cesky(u.termin) : 'bez termínu'})`)
    .join('\n');
  const casti = [
    `Zápis z porady: ${udaje.nazev || 'pedagogická rada'}`,
    `Datum: ${udaje.datum ? cesky(udaje.datum) : cesky(kontext.dnes)}\nPřítomni: ${udaje.pritomni || '(doplňte)'}`,
    `Projednáno:\n${odrazky(udaje.body)}`,
    `Usnesení:\n${odrazky(udaje.usneseni)}`,
    `Úkoly:\n${ukoly || '– (žádné)'}`,
    'Zapsal: [UCITEL]',
  ];
  return {
    zak: null,
    trida: null,
    hodnoty: { UCITEL: kontext.podpis, SKOLA: kontext.skola },
    druh: 'zapis_porady',
    nazev: 'Zápis z porady',
    predmetZpravy: `Zápis z porady – ${udaje.nazev || 'pedagogická rada'}`,
    sablona: casti.join('\n\n'),
    kanal: 'dokument, rozeslat sboru',
    schvaluje: 'zastupce',
    adresat: null,
    zdroj: '§ 164 školského zákona (pedagogická rada)',
    fakta: {},
    ukoly: (udaje.ukoly || []).filter((u) => u.co),
    volnyText: [udaje.pritomni, udaje.body, udaje.usneseni].filter(Boolean),
  };
}

// Podklad pro klasifikační poradu za jednu třídu a předmět.
export function podkladKeKlasifikaci(uvazek, stavy, zaci, kontext) {
  const radky = stavy.map((s) => {
    const z = zaci.find((x) => x.kod === s.zak);
    let navrh;
    if (s.stav === 'nelze_hodnotit') {
      navrh = s.absencePresLimit ? 'nelze hodnotit (absence přes limit)' : 'nelze hodnotit (málo známek)';
    } else if (s.navrh.naHrane) {
      navrh = `na hraně ${s.navrh.moznosti.join('/')} – rozhodne vyučující`;
    } else {
      navrh = `návrh ${s.navrh.stupen}`;
    }
    return `${z.prijmeni} ${z.jmeno}: průměr ${formatPrumeru(s.prumer)}, známek ${s.pocet}, ${navrh}`;
  });
  const casti = [
    `Podklad ke klasifikaci: ${uvazek.predmet}, třída ${uvazek.trida}`,
    `Stav k ${cesky(kontext.dnes)}. Vážený průměr; stupeň navrhuje agent jen tam, kde je průměr jednoznačný.`,
    radky.join('\n'),
    'Vyučující: [UCITEL]',
  ];
  return {
    zak: null,
    trida: uvazek.trida,
    hodnoty: { UCITEL: kontext.podpis, SKOLA: kontext.skola },
    druh: 'podklad_klasifikace',
    nazev: `Podklad ke klasifikaci – ${uvazek.predmet} ${uvazek.trida}`,
    predmetZpravy: `Podklad ke klasifikaci – ${uvazek.predmet} ${uvazek.trida}`,
    sablona: casti.join('\n\n'),
    kanal: 'dokument pro klasifikační poradu',
    schvaluje: 'ucitel',
    adresat: null,
    zdroj: '§ 69 školského zákona; školní řád',
    fakta: {},
    // Obsahuje jména celé třídy, do modelu se neposílá.
    bezAi: true,
  };
}

export function planPodpory(zak, udaje, kontext) {
  const jeIvp = udaje.druh === 'IVP';
  const casti = jeIvp
    ? [
        'Individuální vzdělávací plán – pracovní návrh',
        `[ZAK], třída [TRIDA]\nŠkolní rok: ${udaje.skolniRok || '(doplňte)'}\nŠkolské poradenské zařízení: ${udaje.spz || '(doplňte)'}`,
        `Vzdělávací potřeby podle doporučení:\n${odrazky(udaje.potreby)}`,
        `Úpravy obsahu a výstupů vzdělávání:\n${odrazky(udaje.obsah)}`,
        `Metody výuky a organizace:\n${odrazky(udaje.metody)}`,
        `Způsob zadávání úkolů, ověřování a hodnocení:\n${odrazky(udaje.hodnoceni)}`,
        `Pomůcky a další podpora:\n${odrazky(udaje.pomucky)}`,
        `Vyhodnocení: nejméně jednou ročně se školským poradenským zařízením.`,
        'Návrh vychází z doporučení školského poradenského zařízení. Závazná je struktura podle přílohy č. 2 vyhlášky č. 27/2016 Sb.',
      ]
    : [
        'Plán pedagogické podpory – pracovní návrh',
        `[ZAK], třída [TRIDA]\nZačátek poskytování podpory: ${udaje.od ? cesky(udaje.od) : cesky(kontext.dnes)}`,
        `Popis obtíží a vzdělávacích potřeb:\n${odrazky(udaje.potreby)}`,
        `Cíle podpory:\n${odrazky(udaje.cile)}`,
        `Podpůrná opatření ve škole (metody, organizace, hodnocení, pomůcky):\n${odrazky(udaje.metody)}`,
        `Podpora při domácí přípravě:\n${odrazky(udaje.domaci)}`,
        `Vyhodnocení: nejpozději po ${PREDPIS.plppVyhodnoceniMesice} měsících od začátku poskytování podpory.`,
      ];
  return {
    ...zaklad(zak, kontext),
    druh: jeIvp ? 'ivp' : 'plpp',
    nazev: jeIvp ? 'Návrh IVP' : 'Návrh PLPP',
    predmetZpravy: jeIvp ? 'Individuální vzdělávací plán' : 'Plán pedagogické podpory',
    sablona: casti.join('\n\n'),
    kanal: 'dokument, založit do dokumentace žáka',
    schvaluje: jeIvp ? 'reditel' : 'tridni',
    adresat: null,
    zdroj: 'vyhláška č. 27/2016 Sb., § 3, § 4 a § 10',
    fakta: {},
    volnyText: [udaje.potreby, udaje.obsah, udaje.cile, udaje.metody, udaje.hodnoceni, udaje.pomucky, udaje.domaci, udaje.spz].filter(Boolean),
  };
}

export function tematickyPlanText(udaje, rozvrh, kontext) {
  const radky = rozvrh.tydny.map((t) => {
    const temata = t.temata.map((x) => `${x.nazev} (${x.hodin} h)`).join(', ') || 'rezerva';
    return `${cesky(t.od)} – ${cesky(t.do)}: ${temata}` + (t.rezerva && t.temata.length ? `, rezerva ${t.rezerva} h` : '');
  });
  const bilance =
    rozvrh.rozdil >= 0
      ? `Témata potřebují ${rozvrh.potreba} h, k dispozici je ${rozvrh.kDispozici} h, rezerva ${rozvrh.rozdil} h.`
      : `Témata potřebují ${rozvrh.potreba} h, k dispozici je jen ${rozvrh.kDispozici} h. Chybí ${-rozvrh.rozdil} h.`;
  const casti = [
    `Tematický plán: ${udaje.predmet}, třída ${udaje.trida}`,
    `Období ${cesky(udaje.od)} – ${cesky(udaje.do)}, ${udaje.hodinTydne} h týdně.\n${bilance}`,
    radky.join('\n'),
    'Vyučující: [UCITEL]',
  ];
  return {
    zak: null,
    trida: udaje.trida,
    hodnoty: { UCITEL: kontext.podpis, SKOLA: kontext.skola },
    druh: 'tematicky_plan',
    nazev: `Tematický plán – ${udaje.predmet} ${udaje.trida}`,
    predmetZpravy: `Tematický plán – ${udaje.predmet} ${udaje.trida}`,
    sablona: casti.join('\n\n'),
    kanal: 'dokument, odevzdat vedení',
    schvaluje: 'ucitel',
    adresat: null,
    zdroj: 'školní vzdělávací program',
    fakta: {},
    bezAi: true,
  };
}
