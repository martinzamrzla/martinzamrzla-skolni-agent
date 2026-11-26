// Kontrola textu, který vrátí jazykový model. Model smí měnit formulace,
// ne fakta. Neprojde-li text kontrolou, aplikace nechá původní šablonu.

import { obsahujeJmeno, znackyVTextu } from './pseudonym.js';

const cislaVTextu = (text) =>
  (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((c) => c.replace(',', '.').replace(/^0+(?=\d)/, ''));

// Slova, která do návrhu smí napsat jen člověk: model nesmí předjímat rozhodnutí
// ředitele ani hrozit kroky, které v podkladech nejsou.
const ZAKAZANE = [
  /vylou[čc]/i,
  /trestn/i,
  /polici/i,
  /soud/i,
  /OSPOD/i,
  /soci[aá]ln[ěeí]\s*[- ]?pr[aá]vn/i,
  /diagn[oó]z/i,
];

export function zkontrolujNavrh(text, sablona, jmena = []) {
  const duvody = [];
  if (!text || !text.trim()) return { ok: false, duvody: ['Model vrátil prázdný text.'] };

  const povolena = new Set(cislaVTextu(sablona));
  const cizi = [...new Set(cislaVTextu(text).filter((c) => !povolena.has(c)))];
  if (cizi.length) duvody.push(`Čísla, která nejsou v podkladech: ${cizi.join(', ')}.`);

  const puvodniZnacky = znackyVTextu(sablona);
  const chybi = puvodniZnacky.filter((z) => !text.includes(z));
  if (chybi.length) duvody.push(`Chybí značky: ${chybi.join(', ')}.`);
  const navic = znackyVTextu(text).filter((z) => !puvodniZnacky.includes(z));
  if (navic.length) duvody.push(`Neznámé značky: ${navic.join(', ')}.`);

  if (obsahujeJmeno(text, jmena)) duvody.push('Text obsahuje jméno ze seznamu školy.');

  for (const vzor of ZAKAZANE) {
    if (vzor.test(text) && !vzor.test(sablona)) {
      duvody.push(`Text mluví o něčem, co v podkladech není (${vzor.source.replace(/\\[sS]\*|\[|\]|\\/g, '')}).`);
    }
  }

  if (text.length > Math.max(sablona.length * 1.6, sablona.length + 400)) {
    duvody.push('Text je výrazně delší než původní návrh.');
  }
  return { ok: duvody.length === 0, duvody };
}
