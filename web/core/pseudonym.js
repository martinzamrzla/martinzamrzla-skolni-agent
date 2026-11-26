// Ochrana jmen před odesláním do jazykového modelu.
//
// První pojistka: podklady pro model jména vůbec neobsahují. Text návrhu má místo
// nich značky ([ZAK], [TRIDA], [UCITEL]) a skutečné údaje dosadí až prohlížeč.
// Druhá pojistka: volný text, který napíše učitel, se před odesláním projde
// a známá jména se nahradí značkou. Zachytí i běžné skloňování, ne však přezdívky
// a některé tvary s vypadávajícím „e“ (Zdeněk → Zdeňka).
// Hledá se jen s velkým počátečním písmenem, aby příjmení Žák nebo Tichý
// nezakrývalo běžná slova „žák“ a „tichý“ uprostřed věty.

const PISMENO = '\\p{L}';
const SAMOHLASKY = 'aáeéěiíoóuúůyý';

function kmen(jmeno) {
  const j = jmeno.trim();
  if (j.length < 3) return null;
  const posledni = j[j.length - 1].toLowerCase();
  // Marek → Marka, Pavel → Pavla: „e“ před koncovou souhláskou může vypadnout.
  const m = j.match(/^(.+)e([klc])$/i);
  if (m && j.length >= 5) return `${unik(m[1])}e?${m[2]}`;
  if (SAMOHLASKY.includes(posledni) && j.length >= 4) return unik(j.slice(0, -1));
  return unik(j);
}

const unik = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function vzorJmen(jmena) {
  const kmeny = [...new Set(jmena.flatMap((j) => j.split(/\s+/)).map(kmen).filter(Boolean))];
  if (!kmeny.length) return null;
  // Nejdelší kmeny první, aby „Nováková“ nevyhrál kratší „Novák“.
  kmeny.sort((a, b) => b.length - a.length);
  return new RegExp(`(?<!${PISMENO})(?:${kmeny.join('|')})${PISMENO}{0,4}(?!${PISMENO})`, 'gu');
}

// osoby: [{ jmeno, prijmeni, zastupce }] – všichni, o kom by text mohl být.
export function jmenaOsob(osoby) {
  return osoby.flatMap((o) => [o.jmeno, o.prijmeni, o.zastupce].filter(Boolean));
}

export function zakryjJmena(text, jmena, znacka = '[JMENO]') {
  const vzor = vzorJmen(jmena);
  if (!vzor) return { text, nalezeno: [] };
  const nalezeno = [];
  const vysledek = text.replace(vzor, (shoda) => {
    nalezeno.push(shoda);
    return znacka;
  });
  return { text: vysledek, nalezeno };
}

export const obsahujeJmeno = (text, jmena) => zakryjJmena(text, jmena).nalezeno.length > 0;

// Dosadí skutečné údaje za značky až v prohlížeči.
export function dosadZnacky(text, hodnoty) {
  return text.replace(/\[([A-Z_]+)\]/g, (cela, klic) => (klic in hodnoty ? hodnoty[klic] : cela));
}

export const znackyVTextu = (text) => [...new Set(text.match(/\[[A-Z_]+\]/g) ?? [])];
