// Výchozí nastavení. Dvě skupiny hodnot:
//  - "predpis": lhůty a počty z právních předpisů (viz docs/pravidla-a-zdroje.md).
//    Škola je nemění; mění se jen novelou.
//  - "skolniRad": pravidla, která si každá škola určuje sama. Zde je UKÁZKOVÝ
//    školní řád. Před nasazením je nutné přepsat ho podle řádu konkrétní školy.

export const PREDPIS = Object.freeze({
  // § 67 odst. 1 školského zákona: důvody nepřítomnosti do 3 kalendářních dnů.
  lhutaOmluvyDny: 3,
  // § 68 odst. 2: nejméně 5 vyučovacích dnů bez omluvy, lhůta 10 dnů od doručení výzvy.
  dnuSouvisleNeomluvene: 5,
  lhutaVyzvyDny: 10,
  // § 31 odst. 4: řízení o (podmíněném) vyloučení do 2 měsíců od zjištění.
  lhutaZahajeniRizeniMesice: 2,
  // Vyhláška 27/2016 Sb.: PLPP vyhodnotit nejpozději po 3 měsících,
  // IVP nejméně jednou ročně, IVP zpracovat do 1 měsíce od doporučení a žádosti.
  plppVyhodnoceniMesice: 3,
  ivpVyhodnoceniMesice: 12,
  ivpZpracovaniMesice: 1,
});

export const VYCHOZI_NASTAVENI = {
  skola: { nazev: 'Gymnázium Na Vyhlídce (smyšlená škola)', typ: 'gymnázium' },

  kalendar: {
    pololetiOd: '2026-09-01',
    pololetiDo: '2027-01-28',
    // Datum, ke kterému ukázka počítá. Prázdné = dnešní den.
    dnes: '2026-11-26',
    volno: [
      '2026-09-28',
      '2026-10-28',
      ['2026-10-29', '2026-10-30'],
      '2026-11-17',
      ['2026-12-23', '2027-01-03'],
    ],
  },

  skolniRad: {
    // Podíl zameškaných hodin v předmětu, od kterého vyučující může navrhnout
    // hodnocení v náhradním termínu.
    limitAbsenceProcent: 25,
    // Od jaké části limitu začít upozorňovat (0,8 = od 20 % při limitu 25 %).
    pasmoVarovani: 0.8,
    // Neomluvené hodiny za pololetí a opatření, které školní řád předpokládá.
    stupneOpatreni: [
      { odHodin: 1, druh: 'napomenuti_tu' },
      { odHodin: 3, druh: 'dutka_tu' },
      { odHodin: 9, druh: 'dutka_rs' },
      { odHodin: 17, druh: 'jednani_vylouceni' },
    ],
    // Nejmenší počet známek, aby bylo z čeho hodnotit.
    minZnamek: 3,
    // Průměr mezi x,40 a x,60 agent nezaokrouhluje a nechá rozhodnutí na učiteli.
    hranaOd: 0.4,
    hranaDo: 0.6,
    // Průměr, od kterého hrozí nedostatečná.
    hroziNedostatecnaOd: 4.5,
    uzaverkaKlasifikace: '2027-01-21',
  },

  // Kolik dní předem upozornit na blížící se termín.
  upozornitDniPredem: 21,

  ai: {
    // Adresa služby v AWS. Prázdné = návrhy se píší jen ze šablon.
    adresa: '',
  },
};

export const OPATRENI = Object.freeze({
  napomenuti_tu: { nazev: 'napomenutí třídního učitele', uklada: 'tridni', poradi: 1 },
  dutka_tu: { nazev: 'důtka třídního učitele', uklada: 'tridni', poradi: 2 },
  dutka_rs: { nazev: 'důtka ředitele školy', uklada: 'reditel', poradi: 3 },
  jednani_vylouceni: {
    nazev: 'projednání s ředitelem (možné podmíněné vyloučení)',
    uklada: 'reditel',
    poradi: 4,
  },
});

export const dnesniDatum = (nastaveni) =>
  nastaveni.kalendar.dnes || new Date().toISOString().slice(0, 10);
