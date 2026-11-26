// Komu smí která zpráva jít. Na střední škole rozhoduje zletilost žáka.

import { vek } from './datum.js';

export const jeZletily = (zak, dnes) => vek(zak.narozen, dnes) >= 18;

const celeJmeno = (zak) => `${zak.jmeno} ${zak.prijmeni}`;

// druh: absence_upozorneni | prospech | pozvanka | opatreni | vyzva_68
export function adresati(zak, druh, dnes) {
  const zletily = jeZletily(zak, dnes);
  const zakAdresat = { role: 'žák', jmeno: celeJmeno(zak), kontakt: zak.emailZaka };
  const zastupce = { role: 'zákonný zástupce', jmeno: zak.zastupce, kontakt: zak.emailZastupce };
  const rodic = { role: 'rodič', jmeno: zak.zastupce, kontakt: zak.emailZastupce };

  if (zletily) {
    const vysledek = { zletily, komu: [zakAdresat], kopieNaVyber: [], poznamky: [] };
    if (druh === 'absence_upozorneni' || druh === 'prospech') {
      vysledek.kopieNaVyber.push(rodic);
      vysledek.poznamky.push(
        'Žák je zletilý. Rodič má právo na informace o průběhu a výsledcích vzdělávání, ' +
          'pokud vůči žákovi plní vyživovací povinnost (§ 21 odst. 3 školského zákona). ' +
          'Kopii rodiči přidejte, jen pokud to platí.',
      );
    } else {
      vysledek.poznamky.push('Žák je zletilý, zpráva jde jen jemu.');
    }
    if (druh === 'vyzva_68') vysledek.poznamky.push('Výzvu doručte písemně, ne jen zprávou v systému.');
    return vysledek;
  }

  const vysledek = { zletily, komu: [zastupce], kopieNaVyber: [], poznamky: [] };
  if (druh === 'opatreni') {
    // Vyhláška 13/2005 Sb., § 10: oznámit žákovi i zákonnému zástupci nezletilého žáka.
    vysledek.komu = [zakAdresat, zastupce];
    vysledek.poznamky.push('Opatření se prokazatelně oznamuje žákovi i zákonnému zástupci.');
  } else {
    vysledek.kopieNaVyber.push(zakAdresat);
  }
  if (druh === 'vyzva_68') vysledek.poznamky.push('Výzvu doručte písemně, ne jen zprávou v systému.');
  return vysledek;
}
