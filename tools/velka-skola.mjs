// Smyšlená velká škola pro zátěžovou zkoušku: 1 ředitelka, 2 zástupci, 50 učitelů,
// 20 tříd po 28 žácích, 10 předmětů. Vrací soubory ve stejném formátu jako data/ukazka.

import { vyucovaciDny } from '../web/core/datum.js';
import { VYCHOZI_NASTAVENI } from '../web/core/nastaveni.js';

export function velkaSkola({ trid = 20, zakuVeTride = 28 } = {}) {
  let a = 53;
  const rnd = () => {
    a = (a * 1103515245 + 12345) % 2147483648;
    return a / 2147483648;
  };
  const cele = (od, doKdy) => od + Math.floor(rnd() * (doKdy - od + 1));
  const kal = VYCHOZI_NASTAVENI.kalendar;
  const dny = vyucovaciDny(kal.pololetiOd, kal.dnes, kal);
  const predmety = ['Český jazyk', 'Anglický jazyk', 'Matematika', 'Fyzika', 'Chemie', 'Biologie', 'Dějepis', 'Zeměpis', 'Základy společenských věd', 'Informatika'];

  const ucitele = ['kod;jmeno;funkce', 'U01;Mgr. Alena Kovářová;reditel', 'U02;Mgr. Tomáš Beran;zastupce', 'U03;Mgr. Ivana Dlouhá;zastupce'];
  for (let i = 0; i < 50; i += 1) ucitele.push(`U${String(i + 4).padStart(2, '0')};Mgr. Učitel ${i + 1};`);
  const kodUcitele = (i) => `U${String(i + 4).padStart(2, '0')}`;

  const tridy = ['trida;tridni'];
  const uvazky = ['trida;predmet;ucitel;hodin_tydne;oduceno'];
  const zaci = ['kod;prijmeni;jmeno;pohlavi;trida;narozen;zastupce;email_zastupce;email_zaka;plni_psd'];
  const absence = ['zak;datum;predmet;hodin;stav;cely_den'];
  const znamky = ['zak;predmet;datum;znamka;vaha;tema'];
  let poradi = 0;
  for (let t = 0; t < trid; t += 1) {
    const trida = `${1 + Math.floor(t / 5)}.${'ABCDE'[t % 5]}`;
    tridy.push(`${trida};${kodUcitele(t)}`);
    // Každý předmět má pět vyučujících; třídy se mezi ně dělí.
    predmety.forEach((p, i) => uvazky.push(`${trida};${p};${kodUcitele(i * 5 + (t % 5))};3;${Math.round(dny.length * 0.6)}`));
    for (let z = 0; z < zakuVeTride; z += 1) {
      poradi += 1;
      const kod = `Z${String(poradi).padStart(4, '0')}`;
      zaci.push(`${kod};Příjmení${poradi};Jméno${poradi};${z % 2 ? 'M' : 'Ž'};${trida};${2011 - Math.floor(t / 5)}-0${1 + (z % 9)}-15;Rodič ${poradi};rodic${poradi}@rodice.example;zak${poradi}@zaci.example;N`);
      const epizod = cele(0, 4);
      for (let e = 0; e < epizod; e += 1) {
        const datum = dny[cele(0, dny.length - 1)];
        for (let h = 0; h < 3; h += 1) absence.push(`${kod};${datum};${predmety[cele(0, 9)]};1;O;N`);
      }
      // Dva žáci v každé třídě mají neomluvené hodiny, aby měl každý třídní co řešit.
      if (z < 2) for (let h = 0; h < 4 + z * 6; h += 1) absence.push(`${kod};${dny[cele(0, dny.length - 1)]};${predmety[h % 10]};1;N;N`);
      for (const p of predmety) for (let i = 0; i < 5; i += 1) znamky.push(`${kod};${p};${dny[cele(0, dny.length - 1)]};${cele(1, 4)};${cele(1, 3)};test`);
    }
  }
  const text = (radky) => `${radky.join('\n')}\n`;
  return { zaci: text(zaci), ucitele: text(ucitele), tridy: text(tridy), uvazky: text(uvazky), absence: text(absence), znamky: text(znamky) };
}
