// Fronta návrhů a záznam o tom, kdo co schválil. Nic neodchází bez schválení
// člověkem s příslušnou rolí. Záznam neobsahuje text zpráv, jen co se stalo.

export const STAVY = Object.freeze({
  navrh: 'Návrh',
  schvaleno: 'Schváleno',
  odeslano: 'Odesláno',
  zahozeno: 'Zahozeno',
});

// Kdo smí návrh schválit: 'tridni' (třídní učitel žáka), 'ucitel' (autor),
// 'zastupce', 'reditel'. Ředitel smí schválit vše, zástupce vše kromě věcí ředitele.
export function smiSchvalit(navrh, kdo) {
  if (kdo.role === 'reditel') return true;
  if (navrh.schvaluje === 'reditel') return false;
  if (kdo.role === 'zastupce') return true;
  if (navrh.schvaluje === 'tridni') return kdo.tridy?.includes(navrh.trida) ?? false;
  if (navrh.schvaluje === 'ucitel') return navrh.autor === kdo.kod;
  return false;
}

export const prazdnaFronta = () => ({ navrhy: [], zaznam: [], citac: 0 });

function zapis(fronta, cas, kdo, akce, navrh) {
  fronta.zaznam.unshift({
    cas,
    kdo: kdo.jmeno,
    role: kdo.role,
    akce,
    navrh: navrh.id,
    druh: navrh.druh,
    trida: navrh.trida ?? '',
    zak: navrh.zak ?? '',
  });
}

export function zalozNavrh(fronta, navrh, kdo, cas) {
  fronta.citac += 1;
  const novy = {
    ...navrh,
    id: `N${String(fronta.citac).padStart(5, '0')}`,
    stav: 'navrh',
    autor: kdo.kod,
    autorJmeno: kdo.jmeno,
    zalozeno: cas,
    zdrojTextu: navrh.zdrojTextu ?? 'sablona',
  };
  fronta.navrhy.unshift(novy);
  zapis(fronta, cas, kdo, 'založil návrh', novy);
  return novy;
}

const najdi = (fronta, id) => {
  const n = fronta.navrhy.find((x) => x.id === id);
  if (!n) throw new Error(`Návrh ${id} neexistuje.`);
  return n;
};

export function upravNavrh(fronta, id, zmeny, kdo, cas) {
  const n = najdi(fronta, id);
  if (n.stav !== 'navrh') throw new Error('Upravit lze jen návrh, který ještě nebyl schválen.');
  Object.assign(n, zmeny);
  zapis(fronta, cas, kdo, zmeny.zdrojTextu === 'ai' ? 'přijal formulaci od AI' : 'text' in zmeny ? 'upravil text' : 'upravil adresáty', n);
  return n;
}

export function schvalNavrh(fronta, id, kdo, cas) {
  const n = najdi(fronta, id);
  if (n.stav !== 'navrh') throw new Error('Tento návrh už schválený nebo zahozený je.');
  if (!smiSchvalit(n, kdo)) {
    throw new Error(
      n.schvaluje === 'reditel' ? 'Tento návrh schvaluje ředitel školy.' : 'Tento návrh schvaluje třídní učitel nebo vedení.',
    );
  }
  n.stav = 'schvaleno';
  n.schvalil = kdo.jmeno;
  n.schvaleno = cas;
  zapis(fronta, cas, kdo, 'schválil', n);
  return n;
}

export function oznacOdeslano(fronta, id, kdo, cas) {
  const n = najdi(fronta, id);
  if (n.stav !== 'schvaleno') throw new Error('Odeslat lze jen schválený návrh.');
  n.stav = 'odeslano';
  n.odeslano = cas;
  zapis(fronta, cas, kdo, 'označil jako odeslané', n);
  return n;
}

export function zahodNavrh(fronta, id, kdo, cas) {
  const n = najdi(fronta, id);
  if (n.stav === 'odeslano') throw new Error('Odeslaný návrh už zahodit nejde.');
  n.stav = 'zahozeno';
  zapis(fronta, cas, kdo, 'zahodil', n);
  return n;
}
