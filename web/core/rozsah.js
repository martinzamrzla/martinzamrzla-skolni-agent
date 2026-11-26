// Kdo co vidí a smí. Používá to server: prohlížeč dostane jen svůj výřez dat
// a o oprávnění rozhoduje server, ne obrazovka.

export const jeVedeni = (kdo) => kdo.role === 'reditel' || kdo.role === 'zastupce';

// Profil přihlášené osoby podle seznamu učitelů. Zástupců může být víc.
export function profilOsoby(data, kod) {
  const u = data.ucitele.find((x) => x.kod === kod);
  if (!u) return null;
  return {
    kod: u.kod,
    jmeno: u.jmeno,
    role: u.funkce === 'reditel' ? 'reditel' : u.funkce === 'zastupce' ? 'zastupce' : 'ucitel',
    tridy: data.tridy.filter((t) => t.tridni === u.kod).map((t) => t.trida),
    uci: data.uvazky.filter((x) => x.ucitel === u.kod).map((x) => ({ trida: x.trida, predmet: x.predmet })),
  };
}

// Výřez dat pro prohlížeč.
//  - Vedení: celá škola.
//  - Třídní učitel: celá docházka a známky své třídy, opatření a plány podpory.
//  - Vyučující v cizí třídě: žáci té třídy, ale docházka a známky jen ze svého předmětu.
// Kontakty a data narození prohlížeč nepotřebuje; adresáty určuje server.
export function vyrezDat(data, kdo) {
  const bezKontaktu = (z) => ({ kod: z.kod, prijmeni: z.prijmeni, jmeno: z.jmeno, pohlavi: z.pohlavi, trida: z.trida, narozen: '', zastupce: '', emailZastupce: '', emailZaka: '', plniPovinnouDochazku: z.plniPovinnouDochazku });
  if (jeVedeni(kdo)) return { ...data, zaci: data.zaci.map(bezKontaktu) };

  const tridni = new Set(kdo.tridy);
  const uci = new Set(kdo.uci.map((u) => `${u.trida}|${u.predmet}`));
  const tridy = new Set([...tridni, ...kdo.uci.map((u) => u.trida)]);
  const tridaZaka = new Map(data.zaci.map((z) => [z.kod, z.trida]));
  const smiZaznam = (zak, predmet) => {
    const t = tridaZaka.get(zak);
    return tridni.has(t) || uci.has(`${t}|${predmet}`);
  };
  return {
    ucitele: data.ucitele,
    tridy: data.tridy,
    zaci: data.zaci.filter((z) => tridy.has(z.trida)).map(bezKontaktu),
    uvazky: data.uvazky.filter((u) => tridni.has(u.trida) || uci.has(`${u.trida}|${u.predmet}`)),
    absence: data.absence.filter((a) => smiZaznam(a.zak, a.predmet)),
    znamky: data.znamky.filter((z) => smiZaznam(z.zak, z.predmet)),
    opatreni: data.opatreni.filter((o) => tridni.has(tridaZaka.get(o.zak))),
    podpora: data.podpora.filter((p) => tridni.has(tridaZaka.get(p.zak))),
  };
}

// Návrh vidí autor, třídní učitel dotčené třídy a vedení.
export const vidiNavrh = (navrh, kdo) => jeVedeni(kdo) || navrh.autor === kdo.kod || kdo.tridy.includes(navrh.trida);

// Smí osoba takový návrh založit? Vrací text důvodu, nebo null, pokud smí.
export function procNesmiZalozit(pozadavek, kdo, data) {
  if (jeVedeni(kdo)) return null;
  const { druh } = pozadavek;
  if (druh === 'zapis_porady') return 'Zápis z porady zakládá vedení školy.';
  if (druh === 'podklad_klasifikace' || druh === 'tematicky_plan') {
    const uci = kdo.uci.some((u) => u.trida === pozadavek.trida && u.predmet === pozadavek.predmet);
    return uci ? null : 'Tento předmět v této třídě neučíte.';
  }
  const zak = data.zaci.find((z) => z.kod === pozadavek.zak);
  if (!zak) return 'Vyberte žáka, kterého se návrh týká.';
  if (kdo.tridy.includes(zak.trida)) return null;
  // Vyučující smí upozornit na docházku a prospěch i v třídě, kde není třídní.
  const uciTam = kdo.uci.some((u) => u.trida === zak.trida);
  if (uciTam && (druh === 'absence_upozorneni' || druh === 'prospech')) return null;
  return 'Návrh pro tohoto žáka může založit jeho třídní učitel nebo vedení.';
}
