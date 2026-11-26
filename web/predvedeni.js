// Předvedení: dva panely se stejnou ukázkovou školou, vlevo třídní učitelka,
// vpravo ředitelka. Každý panel je samostatně přihlášená aplikace.

const kod = new URLSearchParams(location.search).get('skola');

async function zalozSkolu() {
  const odpoved = await fetch('/api/piskoviste', { method: 'POST', headers: { 'content-type': 'application/json', 'x-skolni-agent': '1' }, body: '{}' });
  const data = await odpoved.json().catch(() => ({}));
  if (!odpoved.ok) throw new Error(data.chyba || 'Ukázku se nepodařilo založit.');
  location.replace(`/predvedeni.html?skola=${encodeURIComponent(data.kod)}`);
}

function ohlas(text) {
  document.getElementById('popis-levy').textContent = text;
}

async function start() {
  if (!kod) return zalozSkolu();
  const odpoved = await fetch(`/api/verejne?skola=${encodeURIComponent(kod)}`);
  // Kopie školy z adresy už neexistuje (maže se po hodině bez použití): založit novou.
  if (odpoved.status === 404) return zalozSkolu();
  const { osoby = [] } = await odpoved.json();
  // Vlevo první třídní učitel, který nemá funkci ve vedení; vpravo ředitel.
  const ucitel = osoby.find((o) => !o.funkce && o.tridy.includes('2.B')) ?? osoby.find((o) => !o.funkce && o.tridy.length);
  const reditel = osoby.find((o) => o.funkce === 'reditel');
  const panel = (id, osoba, role) => {
    document.getElementById(`popis-${id}`).innerHTML = '';
    const b = document.createElement('b');
    b.textContent = osoba.jmeno;
    document.getElementById(`popis-${id}`).append(b, `, ${role}`);
    document.getElementById(id).src = `/?skola=${encodeURIComponent(kod)}&predvedeni=${encodeURIComponent(osoba.kod)}`;
  };
  panel('levy', ucitel, `třídní učitelka ${ucitel.tridy.join(', ')}`);
  panel('pravy', reditel, 'ředitelka školy');
  return undefined;
}

document.getElementById('znovu').addEventListener('click', () => zalozSkolu().catch((chyba) => ohlas(chyba.message)));
document.getElementById('odkaz').addEventListener('click', async (udalost) => {
  const odkaz = `${location.origin}/?skola=${encodeURIComponent(kod)}`;
  try {
    await navigator.clipboard.writeText(odkaz);
    udalost.target.textContent = 'Odkaz je ve schránce';
  } catch {
    udalost.target.textContent = odkaz;
  }
});

start().catch((chyba) => ohlas(chyba.message));
