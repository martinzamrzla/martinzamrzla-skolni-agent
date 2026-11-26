// Termíny u individuálních vzdělávacích plánů (IVP) a plánů pedagogické podpory (PLPP).
// Lhůty jsou z vyhlášky č. 27/2016 Sb.

import { plusMesice, rozdilDnu } from './datum.js';
import { PREDPIS } from './nastaveni.js';

export function terminPodpory(zaznam, nastaveni, dnes) {
  let termin;
  let co;
  if (zaznam.stav === 'ceka_na_zpracovani') {
    termin = plusMesice(zaznam.doporuceniDoruceno, PREDPIS.ivpZpracovaniMesice);
    co = 'zpracovat IVP';
  } else {
    const odKdy = zaznam.posledniVyhodnoceni || zaznam.od;
    const mesice = zaznam.druh === 'PLPP' ? PREDPIS.plppVyhodnoceniMesice : PREDPIS.ivpVyhodnoceniMesice;
    termin = plusMesice(odKdy, mesice);
    co = zaznam.druh === 'PLPP' ? 'vyhodnotit PLPP' : 'vyhodnotit IVP se školským poradenským zařízením';
  }
  const zbyva = rozdilDnu(dnes, termin);
  let stav = 'v_terminu';
  if (zbyva < 0) stav = 'po_terminu';
  else if (zbyva <= nastaveni.upozornitDniPredem) stav = 'blizi_se';
  return { ...zaznam, termin, co, zbyva, stavTerminu: stav };
}

export const prehledPodpory = (data, nastaveni, dnes) =>
  data.podpora
    .map((p) => terminPodpory(p, nastaveni, dnes))
    .sort((a, b) => a.zbyva - b.zbyva);
