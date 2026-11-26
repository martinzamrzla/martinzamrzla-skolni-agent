// Práce s daty ve tvaru RRRR-MM-DD. Vše v UTC, aby výpočet nezávisel na pásmu.

export const den = (s) => {
  const [r, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(r, m - 1, d));
};

export const iso = (d) => d.toISOString().slice(0, 10);

export const plusDny = (s, n) => {
  const d = den(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};

// Přičte měsíce a zachová den v měsíci; 31. 1. + 1 měsíc = poslední den února.
export const plusMesice = (s, n) => {
  const d = den(s);
  const denVMesici = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const posledni = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(denVMesici, posledni));
  return iso(d);
};

export const rozdilDnu = (od, doKdy) => Math.round((den(doKdy) - den(od)) / 864e5);

export const cesky = (s) => {
  const [r, m, d] = s.split('-').map(Number);
  return `${d}. ${m}. ${r}`;
};

export const vek = (narozen, kDatu) => {
  const a = den(narozen);
  const b = den(kDatu);
  let roky = b.getUTCFullYear() - a.getUTCFullYear();
  const predNarozeninami =
    b.getUTCMonth() < a.getUTCMonth() ||
    (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate());
  if (predNarozeninami) roky -= 1;
  return roky;
};

// kalendar.volno: pole dnů nebo rozsahů [od, do], kdy se neučí (svátky, prázdniny).
export const jeVolno = (s, kalendar) =>
  (kalendar?.volno ?? []).some((v) => (Array.isArray(v) ? s >= v[0] && s <= v[1] : s === v));

export const jeVyucovaciDen = (s, kalendar) => {
  const denTydne = den(s).getUTCDay();
  if (denTydne === 0 || denTydne === 6) return false;
  return !jeVolno(s, kalendar);
};

export const vyucovaciDny = (od, doKdy, kalendar) => {
  const dny = [];
  for (let s = od; s <= doKdy; s = plusDny(s, 1)) {
    if (jeVyucovaciDen(s, kalendar)) dny.push(s);
  }
  return dny;
};

// Vyučovací týdny (pondělí až pátek) s počtem dnů, kdy se opravdu učí.
export const vyucovaciTydny = (od, doKdy, kalendar) => {
  const tydny = [];
  const start = den(od);
  const posun = (start.getUTCDay() + 6) % 7;
  let pondeli = plusDny(od, -posun);
  while (pondeli <= doKdy) {
    const patek = plusDny(pondeli, 4);
    const dny = vyucovaciDny(pondeli < od ? od : pondeli, patek > doKdy ? doKdy : patek, kalendar);
    if (dny.length) tydny.push({ od: pondeli, do: patek, dnu: dny.length });
    pondeli = plusDny(pondeli, 7);
  }
  return tydny;
};
