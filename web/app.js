// Nuharis Školní agent – webová aplikace. Stav drží v paměti, návrhy a nastavení
// ukládá do prohlížeče. Výpočty jsou v ./core, tady je jen obrazovka.

import { UKAZKA } from './data/ukazka.js';
import { nactiData } from './core/csv.js';
import { cesky, den, vyucovaciDny } from './core/datum.js';
import { OPATRENI, PREDPIS, VYCHOZI_NASTAVENI, dnesniDatum } from './core/nastaveni.js';
import { priznakyAbsence } from './core/absence.js';
import { formatPrumeru } from './core/hodnoceni.js';
import { ctiTemata, rozvrhniTemata } from './core/plan.js';
import { sestavUkoly, spocitejVse, ukolyPro } from './core/ukoly.js';
import * as sablony from './core/zpravy.js';
import { dosadZnacky, jmenaOsob, zakryjJmena } from './core/pseudonym.js';
import { zkontrolujNavrh } from './core/kontrola.js';
import { STAVY, oznacOdeslano, prazdnaFronta, schvalNavrh, smiSchvalit, upravNavrh, zahodNavrh, zalozNavrh } from './core/fronta.js';

const KLIC = 'nuharis-skolni-agent-v1';
const koren = document.getElementById('aplikace');
// Ve vloženém náhledu (rámec jiné stránky) prohlížeč tisk nepovolí; tlačítko se tam neukazuje.
const V_RAMCI = window.self !== window.top;

// Úložiště prohlížeče může chybět nebo být plné; aplikace pak běží jen z paměti.
const uloziste = {
  nacti() {
    try {
      return JSON.parse(localStorage.getItem(KLIC)) ?? {};
    } catch {
      return {};
    }
  },
  uloz() {
    try {
      localStorage.setItem(KLIC, JSON.stringify({ nastaveni: S.nastaveni, fronta: S.fronta, role: S.role, osoba: S.osoba }));
    } catch {
      /* bez uložení */
    }
  },
};

const kopie = (o) => JSON.parse(JSON.stringify(o));
const ulozene = uloziste.nacti();

const S = {
  nastaveni: { ...kopie(VYCHOZI_NASTAVENI), ...(ulozene.nastaveni ?? {}) },
  data: nactiData(UKAZKA),
  vlastniData: false,
  fronta: ulozene.fronta ?? prazdnaFronta(),
  role: ulozene.role ?? 'ucitel',
  osoba: ulozene.osoba ?? 'U03',
  pohled: 'prehled',
  trida: null,
  uvazek: null,
  rozbaleny: null,
  navrh: null,
  druhFormulare: 'pozvanka',
  formular: {},
  planNahled: null,
  hlaska: null,
  pracuje: false,
  verze: 0,
};

let pamet = { verze: -1, hodnota: null };
function vypocet() {
  if (pamet.verze !== S.verze) {
    const dnes = dnesniDatum(S.nastaveni);
    const v = spocitejVse(S.data, S.nastaveni, dnes);
    pamet = { verze: S.verze, hodnota: { ...v, dnes, ukoly: sestavUkoly(S.data, S.nastaveni, dnes, v) } };
  }
  return pamet.hodnota;
}

const e = (s) => String(s ?? '').replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z]);
const ted = () => new Date().toISOString();
const casCesky = (isoCas) => new Date(isoCas).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const zakPodle = (kod) => S.data.zaci.find((z) => z.kod === kod);
const ucitelPodle = (kod) => S.data.ucitele.find((u) => u.kod === kod);
const jmenoZaka = (z) => `${z.prijmeni} ${z.jmeno}`;
const zaciTridy = (trida) => S.data.zaci.filter((z) => z.trida === trida).sort((a, b) => jmenoZaka(a).localeCompare(jmenoZaka(b), 'cs'));
const funkce = (f) => S.data.ucitele.find((u) => u.funkce === f);
const NAZVY_ROLI = { ucitel: 'Učitel', zastupce: 'Zástupce', reditel: 'Ředitel' };
const MODULY = { absence: 'Absence', hodnoceni: 'Hodnocení', plany: 'Plány a podpora' };
// Příklad témat do formuláře tematického plánu; učitel je přepíše podle svého ŠVP.
const PRIKLAD_TEMAT = {
  'Český jazyk': 'Realismus ve světové literatuře; 14\nČeská literatura 2. poloviny 19. století; 16\nSkladba: souvětí; 12\nPublicistický styl; 10\nSlohová práce a její rozbor; 6',
  'Anglický jazyk': 'Present perfect a past simple; 14\nCestování a doprava; 12\nPodmínkové věty; 12\nPsaní: formální e-mail; 8\nPoslech a konverzace; 10',
  Matematika: 'Kvadratické rovnice a nerovnice; 16\nFunkce a jejich vlastnosti; 18\nGoniometrie; 14\nOpakování a písemné práce; 8',
  Fyzika: 'Mechanická práce a energie; 8\nGravitační pole; 7\nMechanika tuhého tělesa; 8\nMechanika tekutin; 7\nOpakování a laboratorní práce; 4',
  Biologie: 'Stavba rostlinného těla; 8\nFyziologie rostlin; 8\nSystém rostlin; 10\nLaboratorní práce; 4',
  Dějepis: 'Vrcholný středověk; 8\nHusitství; 6\nRenesance a zámořské objevy; 8\nReformace; 6',
  'Základy společenských věd': 'Psychologie osobnosti; 8\nSociální skupiny; 8\nKomunikace a konflikt; 6\nOpakování; 4',
};

function kdo() {
  if (S.role === 'reditel') return { kod: funkce('reditel')?.kod ?? 'R', jmeno: funkce('reditel')?.jmeno ?? 'Ředitel školy', role: 'reditel', tridy: [] };
  if (S.role === 'zastupce') return { kod: funkce('zastupce')?.kod ?? 'ZR', jmeno: funkce('zastupce')?.jmeno ?? 'Zástupce ředitele', role: 'zastupce', tridy: [] };
  const u = ucitelPodle(S.osoba) ?? S.data.ucitele[0];
  return { kod: u.kod, jmeno: u.jmeno, role: 'ucitel', tridy: S.data.tridy.filter((t) => t.tridni === u.kod).map((t) => t.trida) };
}
const jeVedeni = () => S.role !== 'ucitel';
const viditelneTridy = () => (jeVedeni() ? S.data.tridy.map((t) => t.trida) : kdo().tridy);

// Podpis pod návrhem: kdo opatření ukládá, ne kdo návrh připravil.
function kontextNavrhu(schvaluje, trida) {
  const v = vypocet();
  let podpis = kdo().jmeno;
  if (schvaluje === 'reditel') podpis = funkce('reditel')?.jmeno ?? podpis;
  else if (schvaluje === 'tridni' && trida) {
    podpis = ucitelPodle(S.data.tridy.find((t) => t.trida === trida)?.tridni)?.jmeno ?? podpis;
  }
  return { dnes: v.dnes, rad: S.nastaveni.skolniRad, podpis, skola: S.nastaveni.skola.nazev };
}

function hlas(text, zle = false) {
  S.hlaska = { text, zle };
  clearTimeout(hlas.casovac);
  hlas.casovac = setTimeout(() => {
    S.hlaska = null;
    vykresli();
  }, 6000);
}

const otevrenyNavrh = (zak, druh) => S.fronta.navrhy.find((n) => n.zak === zak && n.druh === druh && (n.stav === 'navrh' || n.stav === 'schvaleno'));

function zaloz(navrh, doplnky = {}) {
  const novy = zalozNavrh(S.fronta, { ...navrh, text: dosadZnacky(navrh.sablona, navrh.hodnoty), kopie: false, ...doplnky }, kdo(), ted());
  S.navrh = novy.id;
  S.pohled = 'fronta';
  uloziste.uloz();
  return novy;
}

// Návrh z docházky nebo klasifikace jednoho žáka.
function navrhProZaka(druh, kodZaka) {
  const v = vypocet();
  const zak = zakPodle(kodZaka);
  const s = v.souhrny.get(kodZaka);
  if (druh === 'absence_upozorneni') return sablony.upozorneniNaAbsenci(zak, s, kontextNavrhu('tridni', zak.trida));
  if (druh === 'opatreni') return sablony.oznameniOpatreni(zak, s, kontextNavrhu(OPATRENI[s.navrh.druh].uklada, zak.trida));
  if (druh === 'vyzva_68') return sablony.vyzvaPodle68(zak, s, kontextNavrhu('reditel', zak.trida));
  if (druh === 'prospech') {
    const stavy = v.klasifikace.flatMap((u) => u.stavy).filter((x) => x.zak === kodZaka && (x.hroziNedostatecna || x.maloPodkladu || x.absencePresLimit));
    return sablony.informaceOProspechu(zak, stavy, kontextNavrhu('tridni', zak.trida));
  }
  throw new Error(`Neznámý druh návrhu: ${druh}`);
}

// ---------- obrazovka ----------

function vykresli() {
  const k = kdo();
  const v = vypocet();
  const moje = ukolyPro(v.ukoly, k);
  const keSchvaleni = S.fronta.navrhy.filter((n) => n.stav === 'navrh' && smiSchvalit(n, k)).length;
  const polozka = (id, nazev, pocet) =>
    `<button data-akce="pohled" data-pohled="${id}" ${S.pohled === id ? 'aria-current="page"' : ''}>${nazev}${pocet ? `<span class="pocet">${pocet}</span>` : ''}</button>`;
  const otevreny = S.fronta.navrhy.find((n) => n.id === S.navrh);
  koren.innerHTML = `
  <div class="ram">
    <nav class="bok" aria-label="Moduly">
      <div class="znacka"><img src="logo.png" alt=""><div><b>NUHARIS</b><span>Školní agent</span></div></div>
      <div class="moduly">
        ${polozka('prehled', 'Co čeká na vás', moje.length)}
        ${polozka('absence', 'Absence a opatření')}
        ${polozka('hodnoceni', 'Hodnocení')}
        ${polozka('zpravy', 'Zprávy a zápisy')}
        ${polozka('plany', 'Plány a podpora žáků')}
        <hr>
        ${polozka('fronta', 'Ke schválení', keSchvaleni)}
        ${polozka('zaznam', 'Záznam')}
        ${polozka('nastaveni', 'Nastavení')}
      </div>
      <p class="pata">${S.vlastniData ? 'Nahraná data školy. Zůstávají jen v paměti tohoto okna.' : 'Ukázková data: smyšlená škola a smyšlená jména.'}<br>Verze 0.1</p>
    </nav>
    <main class="hlavni">
      <div class="kdo">
        <div class="role" role="group" aria-label="Role">
          ${Object.entries(NAZVY_ROLI).map(([r, n]) => `<button data-akce="role" data-role="${r}" aria-pressed="${S.role === r}">${n}</button>`).join('')}
        </div>
        <div class="osoba">
          ${S.role === 'ucitel'
            ? `<label for="osoba" style="margin:0">Přihlášen</label><select id="osoba" data-zmena="osoba">${S.data.ucitele.filter((u) => !u.funkce).map((u) => `<option value="${u.kod}" ${u.kod === k.kod ? 'selected' : ''}>${e(u.jmeno)}</option>`).join('')}</select>`
            : `<span>Přihlášen: ${e(k.jmeno)}</span>`}
          <span>${e(S.nastaveni.skola.nazev)}, stav k ${cesky(v.dnes)}</span>
        </div>
      </div>
      ${POHLEDY[S.pohled](k, v, moje)}
    </main>
  </div>
  ${S.hlaska ? `<div class="hlaska ${S.hlaska.zle ? 'zle' : ''}" role="status">${e(S.hlaska.text)}</div>` : ''}
  <pre class="tisk">${otevreny ? e(otevreny.text) : ''}</pre>`;
}

function tlacitkoNavrhu(druh, zak, popis) {
  const o = otevrenyNavrh(zak, druh);
  if (o) return `<button class="tl tichy" data-akce="otevri" data-id="${o.id}">Otevřít návrh ${o.id}</button>`;
  return `<button class="tl" data-akce="navrh" data-druh="${druh}" data-zak="${zak}">${popis}</button>`;
}

function akceUkolu(u) {
  if (u.akce === 'vyzva_68') return tlacitkoNavrhu('vyzva_68', u.zak, 'Připravit výzvu');
  if (u.akce === 'opatreni') return tlacitkoNavrhu('opatreni', u.zak, 'Připravit oznámení');
  if (u.akce === 'absence_upozorneni') return tlacitkoNavrhu('absence_upozorneni', u.zak, 'Připravit zprávu');
  if (u.akce === 'prospech') return tlacitkoNavrhu('prospech', u.zak, 'Připravit zprávu');
  if (u.akce === 'doplnit_znamky') return `<button class="tl tichy" data-akce="uvazek" data-trida="${e(u.trida)}" data-predmet="${e(u.predmet)}">Otevřít hodnocení</button>`;
  return `<button class="tl tichy" data-akce="pohled" data-pohled="plany">Otevřít plány</button>`;
}

const POHLEDY = {
  prehled(k, v, moje) {
    const neomluvene = [...v.souhrny.values()].filter((s) => s.neomluvene > 0);
    const veta = jeVedeni()
      ? `Škola: ${S.data.zaci.length} žáků, tříd ${S.data.tridy.length}. Žáků s neomluvenou absencí v tomto pololetí: ${neomluvene.length}, neomluvených hodin celkem: ${neomluvene.reduce((a, s) => a + s.neomluvene, 0)}.`
      : k.tridy.length
        ? `Vaše třída: ${k.tridy.join(', ')}. Agent prošel docházku, známky a termíny a vybral, co potřebuje váš zásah.`
        : 'Agent prošel známky ve vašich předmětech a vybral, co potřebuje váš zásah.';
    return `
      <h1>Co dnes čeká na vás</h1>
      <p class="uvod">${veta} Návrh vždy připraví agent, text zkontrolujete a schválíte vy.</p>
      ${moje.length
        ? `<ul class="ukoly">${moje.map((u) => `
            <li class="ukol z${u.zavaznost}">
              <div><h3>${e(u.titul)}</h3><p>${e(u.popis)}</p></div>
              <div class="akce"><span class="modul">${MODULY[u.modul]}</span>${akceUkolu(u)}</div>
            </li>`).join('')}</ul>`
        : '<p class="prazdno">Nic nečeká. Docházka, známky i termíny jsou v pořádku.</p>'}`;
  },

  absence(k, v) {
    const tridy = viditelneTridy();
    if (!tridy.length) return `<h1>Absence a opatření</h1><p class="prazdno">Nejste třídním učitelem žádné třídy. Docházku svých předmětů najdete v Hodnocení.</p>`;
    const trida = tridy.includes(S.trida) ? S.trida : tridy[0];
    const dny = vyucovaciDny(S.nastaveni.kalendar.pololetiOd, v.dnes, S.nastaveni.kalendar);
    const radky = zaciTridy(trida).map((z) => {
      const s = v.souhrny.get(z.kod);
      const pas = dny.map((d, i) => {
        const stav = s.dny.get(d) ?? '';
        const pondeli = i > 0 && den(d).getUTCDay() < den(dny[i - 1]).getUTCDay();
        return `<i class="${stav}${pondeli ? ' po' : ''}"></i>`;
      }).join('');
      const priznaky = priznakyAbsence(s);
      const otevreno = S.rozbaleny === z.kod;
      return `
        <tr class="klik ${otevreno ? 'otevreny' : ''}" data-akce="rozbal" data-zak="${z.kod}" tabindex="0" aria-expanded="${otevreno}">
          <td>${e(jmenoZaka(z))}</td>
          <td><div class="pas" aria-hidden="true">${pas}</div></td>
          <td class="c">${s.celkem}</td>
          <td class="c ${s.neomluvene ? 'zle' : ''}">${s.neomluvene}</td>
          <td class="c ${s.cekajiciPoLhute ? 'pozor' : ''}">${s.cekajici}</td>
          <td>${priznaky.slice(0, 2).map((p) => `<span class="stitek ${p.zavaznost === 3 ? 'zle' : p.zavaznost === 2 ? 'pozor' : ''}">${e(p.text)}</span>`).join(' ')}</td>
        </tr>
        ${otevreno ? `<tr class="detail"><td colspan="6">${detailAbsence(z, s)}</td></tr>` : ''}`;
    }).join('');
    return `
      <h1>Absence a opatření</h1>
      <p class="uvod">Každý dílek pásu je jeden vyučovací den od začátku pololetí. Kliknutím na žáka zobrazíte předměty a návrhy.</p>
      ${tridy.length > 1 ? `<div class="zalozky">${tridy.map((t) => `<button data-akce="trida" data-trida="${t}" aria-pressed="${t === trida}">${t}</button>`).join('')}</div>` : ''}
      <div class="tab-obal"><table>
        <thead><tr><th>Žák</th><th>Docházka od ${cesky(S.nastaveni.kalendar.pololetiOd)}</th><th class="c">Zameškáno h</th><th class="c">Neomluveno</th><th class="c">Bez omluvenky</th><th>Na co si dát pozor</th></tr></thead>
        <tbody>${radky}</tbody>
      </table></div>
      <div class="legenda"><span><i style="background:var(--omluveno)"></i>omluveno</span><span><i style="background:var(--pozor)"></i>čeká na omluvenku</span><span><i style="background:var(--bad)"></i>neomluveno</span></div>`;
  },

  hodnoceni(k, v) {
    const uvazky = v.klasifikace.filter((u) => jeVedeni() || u.ucitel === k.kod);
    if (!uvazky.length) return `<h1>Hodnocení</h1><p class="prazdno">V datech nemáte žádný předmět.</p>`;
    const klic = (u) => `${u.trida}|${u.predmet}`;
    const vybrany = uvazky.find((u) => klic(u) === S.uvazek) ?? (jeVedeni() ? null : uvazky[0]);
    const prehled = jeVedeni()
      ? `<div class="tab-obal"><table>
          <thead><tr><th>Třída</th><th>Předmět</th><th>Vyučující</th><th class="c">Málo známek</th><th class="c">Na hraně</th><th class="c">Hrozí nedostatečná</th><th class="c">Absence přes limit</th></tr></thead>
          <tbody>${uvazky.map((u) => `
            <tr class="klik ${vybrany && klic(u) === klic(vybrany) ? 'otevreny' : ''}" data-akce="uvazek" data-trida="${e(u.trida)}" data-predmet="${e(u.predmet)}" tabindex="0">
              <td>${e(u.trida)}</td><td>${e(u.predmet)}</td><td>${e(ucitelPodle(u.ucitel)?.jmeno)}</td>
              <td class="c ${u.bezPodkladu ? 'pozor' : ''}">${u.bezPodkladu}</td><td class="c">${u.naHrane}</td>
              <td class="c ${u.hroziNedostatecna ? 'zle' : ''}">${u.hroziNedostatecna}</td><td class="c ${u.absencePresLimit ? 'zle' : ''}">${u.absencePresLimit}</td>
            </tr>`).join('')}</tbody></table></div>`
      : `<div class="zalozky">${uvazky.map((u) => `<button data-akce="uvazek" data-trida="${e(u.trida)}" data-predmet="${e(u.predmet)}" aria-pressed="${klic(u) === klic(vybrany)}">${e(u.predmet)} ${e(u.trida)}</button>`).join('')}</div>`;
    return `
      <h1>Hodnocení</h1>
      <p class="uvod">Agent počítá vážený průměr. Stupeň navrhne jen tam, kde je průměr jednoznačný; na hraně rozhodujete vy. Uzávěrka klasifikace je ${cesky(S.nastaveni.skolniRad.uzaverkaKlasifikace)}.</p>
      ${prehled}
      ${vybrany ? detailUvazku(vybrany) : '<p class="prazdno">Vyberte řádek a zobrazí se žáci.</p>'}`;
  },

  zpravy(k) {
    const druhy = { pozvanka: 'Pozvánka k jednání', zapis_jednani: 'Zápis z jednání', ...(jeVedeni() ? { zapis_porady: 'Zápis z porady' } : {}) };
    const druh = druhy[S.druhFormulare] ? S.druhFormulare : 'pozvanka';
    const f = S.formular;
    const tridy = viditelneTridy();
    const vyberZaka = `<div class="pole"><label for="f-zak">Žák</label><select id="f-zak" data-pole="zak">
      <option value="">Vyberte žáka</option>
      ${tridy.map((t) => `<optgroup label="${t}">${zaciTridy(t).map((z) => `<option value="${z.kod}" ${f.zak === z.kod ? 'selected' : ''}>${e(jmenoZaka(z))}</option>`).join('')}</optgroup>`).join('')}</select></div>`;
    const pole = (id, popis, typ = 'text', radku = 0, napoveda = '') =>
      `<div class="pole"><label for="f-${id}">${popis}</label>${radku
        ? `<textarea id="f-${id}" data-pole="${id}" rows="${radku}" placeholder="${e(napoveda)}">${e(f[id])}</textarea>`
        : `<input id="f-${id}" type="${typ}" data-pole="${id}" value="${e(f[id])}" placeholder="${e(napoveda)}">`}</div>`;
    let telo = '';
    if (druh === 'pozvanka') {
      telo = `${tridy.length ? vyberZaka : ''}${pole('duvod', 'Důvod jednání', 'text', 2, 'například opakované pozdní příchody')}
        <div class="radek">${pole('termin', 'Termín', 'text', 0, 'například 3. 12. 2026 v 15:30')}${pole('misto', 'Místo', 'text', 0, 'kabinet, číslo dveří')}</div>`;
    } else if (druh === 'zapis_jednani') {
      telo = `${tridy.length ? vyberZaka : ''}<div class="radek">${pole('datum', 'Datum', 'date')}${pole('pritomni', 'Přítomni', 'text', 0, 'kdo se jednání účastnil')}</div>
        ${pole('duvod', 'Důvod jednání (každý bod na nový řádek)', 'text', 2)}${pole('prubeh', 'Průběh', 'text', 4)}${pole('zavery', 'Závěry a dohodnuté kroky', 'text', 3)}`;
    } else {
      const ukoly = f.ukoly ?? [{}, {}, {}];
      telo = `<div class="radek">${pole('nazev', 'Název porady', 'text', 0, 'pedagogická rada')}${pole('datum', 'Datum', 'date')}</div>
        ${pole('pritomni', 'Přítomni')}${pole('body', 'Projednáno (každý bod na nový řádek)', 'text', 4)}${pole('usneseni', 'Usnesení', 'text', 3)}
        <label>Úkoly</label>
        ${ukoly.map((u, i) => `<div class="radek">
          <div class="pole" style="flex:3 1 240px"><input type="text" aria-label="Úkol ${i + 1}" data-ukol="${i}" data-cast="co" value="${e(u.co)}" placeholder="Co je potřeba udělat"></div>
          <div class="pole"><input type="text" aria-label="Kdo" data-ukol="${i}" data-cast="kdo" value="${e(u.kdo)}" placeholder="Kdo"></div>
          <div class="pole"><input type="date" aria-label="Termín" data-ukol="${i}" data-cast="termin" value="${e(u.termin)}"></div></div>`).join('')}`;
    }
    const zPorad = S.fronta.navrhy.filter((n) => n.druh === 'zapis_porady' && (n.stav === 'schvaleno' || n.stav === 'odeslano')).flatMap((n) => n.ukoly ?? []);
    const dnes = vypocet().dnes;
    return `
      <h1>Zprávy a zápisy</h1>
      <p class="uvod">Zprávy k docházce a prospěchu vznikají přímo z úkolů a z karty žáka. Tady napíšete to, co z dat nevyplývá.</p>
      <div class="zalozky">${Object.entries(druhy).map(([d, n]) => `<button data-akce="druh-formulare" data-druh="${d}" aria-pressed="${d === druh}">${n}</button>`).join('')}</div>
      <div class="karta" style="max-width:760px">${telo}<div class="akce"><button class="tl hlavni-akce" data-akce="vytvor-formular" data-druh="${druh}">Vytvořit návrh</button></div></div>
      ${jeVedeni() && zPorad.length ? `<h2>Úkoly ze schválených zápisů z porad</h2><div class="tab-obal"><table><thead><tr><th>Úkol</th><th>Kdo</th><th>Termín</th></tr></thead><tbody>
        ${zPorad.map((u) => `<tr><td>${e(u.co)}</td><td>${e(u.kdo || 'neurčeno')}</td><td class="${u.termin && u.termin < dnes ? 'zle' : ''}">${u.termin ? cesky(u.termin) : 'bez termínu'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  },

  plany(k, v) {
    const tridy = viditelneTridy();
    const podpora = v.podpora.filter((p) => jeVedeni() || tridy.includes(zakPodle(p.zak).trida));
    const uvazky = S.data.uvazky.filter((u) => jeVedeni() || u.ucitel === k.kod);
    const f = S.formular;
    const stavText = { po_terminu: 'po termínu', blizi_se: 'blíží se', v_terminu: 'v termínu' };
    return `
      <h1>Plány a podpora žáků</h1>
      <h2>Individuální vzdělávací plány a plány pedagogické podpory</h2>
      ${podpora.length ? `<div class="tab-obal"><table>
        <thead><tr><th>Žák</th><th>Plán</th><th>Důvod</th><th>Co udělat</th><th>Termín</th><th></th></tr></thead>
        <tbody>${podpora.map((p) => {
          const z = zakPodle(p.zak);
          return `<tr><td>${e(jmenoZaka(z))}, ${z.trida}</td><td>${p.druh}, ${p.stupen}. stupeň</td><td>${e(p.duvod)}</td><td>${e(p.co)}</td>
            <td><span class="stitek ${p.stavTerminu === 'po_terminu' ? 'zle' : p.stavTerminu === 'blizi_se' ? 'pozor' : ''}">${cesky(p.termin)}, ${stavText[p.stavTerminu]}</span></td>
            <td>${tlacitkoPlanu(p)}</td></tr>`;
        }).join('')}</tbody></table></div>
        <p class="mensi" style="margin-top:8px">Lhůty: plán pedagogické podpory vyhodnotit nejpozději po ${PREDPIS.plppVyhodnoceniMesice} měsících, IVP nejméně jednou ročně, nový IVP zpracovat do 1 měsíce od doporučení a žádosti (vyhláška č. 27/2016 Sb.).</p>`
        : '<p class="prazdno">Ve vašich třídách není žák s IVP ani PLPP.</p>'}
      <h2>Tematický plán</h2>
      ${uvazky.length ? `<div class="karta" style="max-width:760px">
        <div class="radek">
          <div class="pole"><label for="p-uvazek">Předmět a třída</label><select id="p-uvazek" data-pole="planUvazek">${uvazky.map((u) => `<option value="${e(u.trida)}|${e(u.predmet)}" ${f.planUvazek === `${u.trida}|${u.predmet}` ? 'selected' : ''}>${e(u.predmet)} ${e(u.trida)} (${u.hodinTydne} h týdně)</option>`).join('')}</select></div>
          <div class="pole"><label for="p-od">Od</label><input id="p-od" type="date" data-pole="planOd" value="${e(f.planOd ?? '2027-02-01')}"></div>
          <div class="pole"><label for="p-do">Do</label><input id="p-do" type="date" data-pole="planDo" value="${e(f.planDo ?? '2027-06-30')}"></div>
        </div>
        <div class="pole"><label for="p-temata">Témata podle ŠVP: na každý řádek název a počet hodin oddělený středníkem</label>
          <textarea id="p-temata" data-pole="planTemata" rows="7" placeholder="Kinematika hmotného bodu; 10">${e(f.planTemata ?? PRIKLAD_TEMAT[(uvazky.find((u) => `${u.trida}|${u.predmet}` === f.planUvazek) ?? uvazky[0]).predmet] ?? '')}</textarea></div>
        <div class="akce"><button class="tl" data-akce="plan-nahled">Rozvrhnout do týdnů</button>${S.planNahled ? '<button class="tl hlavni-akce" data-akce="plan-uloz">Uložit jako návrh</button>' : ''}</div>
        ${S.planNahled ? nahledPlanu(S.planNahled) : ''}</div>` : '<p class="prazdno">V datech nemáte žádný předmět.</p>'}`;
  },

  fronta(k) {
    const otevreny = S.fronta.navrhy.find((n) => n.id === S.navrh);
    if (otevreny) return detailNavrhu(otevreny, k);
    const navrhy = S.fronta.navrhy.filter((n) => jeVedeni() || n.autor === k.kod || k.tridy.includes(n.trida));
    return `
      <h1>Ke schválení</h1>
      <p class="uvod">Žádný text neodchází sám. Návrh otevřete, upravíte a schválíte. Schválený text zkopírujete do Bakalářů nebo vytisknete.</p>
      ${navrhy.length ? `<div class="tab-obal"><table>
        <thead><tr><th>Číslo</th><th>Návrh</th><th>Týká se</th><th>Stav</th><th>Schvaluje</th><th>Připravil</th></tr></thead>
        <tbody>${navrhy.map((n) => `<tr class="klik" data-akce="otevri" data-id="${n.id}" tabindex="0">
          <td>${n.id}</td><td>${e(n.nazev)}</td><td>${n.zak ? `${e(jmenoZaka(zakPodle(n.zak) ?? { prijmeni: n.zak, jmeno: '' }))}, ${e(n.trida)}` : e(n.trida ?? 'škola')}</td>
          <td><span class="stitek ${n.stav === 'navrh' ? 'pozor' : n.stav === 'zahozeno' ? '' : 'dobre'}">${STAVY[n.stav]}</span></td>
          <td>${{ reditel: 'ředitel', zastupce: 'vedení', tridni: 'třídní učitel', ucitel: 'vyučující' }[n.schvaluje]}</td><td>${e(n.autorJmeno)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="prazdno">Zatím tu není žádný návrh. Začněte v přehledu „Co čeká na vás“.</p>'}`;
  },

  zaznam() {
    const z = S.fronta.zaznam;
    return `
      <h1>Záznam</h1>
      <p class="uvod">Kdo návrh založil, upravil, schválil a odeslal. Texty zpráv se do záznamu neukládají.</p>
      ${z.length ? `<div class="tab-obal"><table><thead><tr><th>Kdy</th><th>Kdo</th><th>Co</th><th>Návrh</th><th>Třída</th></tr></thead>
        <tbody>${z.map((r) => `<tr><td>${casCesky(r.cas)}</td><td>${e(r.kdo)} (${NAZVY_ROLI[r.role].toLowerCase()})</td><td>${e(r.akce)}</td><td>${r.navrh}</td><td>${e(r.trida)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="prazdno">Záznam je prázdný.</p>'}`;
  },

  nastaveni() {
    const r = S.nastaveni.skolniRad;
    const cislo = (cesta, popis, hodnota, krok = 1) => `<div class="pole"><label for="n-${cesta}">${popis}</label><input id="n-${cesta}" type="number" step="${krok}" min="0" data-nast="${cesta}" value="${hodnota}" style="width:120px"></div>`;
    return `
      <h1>Nastavení</h1>
      <h2>Školní řád</h2>
      <p class="uvod">Tyto hodnoty si každá škola určuje sama. Přednastavený je ukázkový řád; před ostrým provozem je přepište podle svého.</p>
      <div class="karta" style="max-width:760px">
        <div class="radek">${cislo('limitAbsenceProcent', 'Limit absence v předmětu (%)', r.limitAbsenceProcent)}${cislo('minZnamek', 'Nejmenší počet známek', r.minZnamek)}${cislo('hroziNedostatecnaOd', 'Hrozí nedostatečná od průměru', r.hroziNedostatecnaOd, 0.1)}</div>
        <label>Neomluvené hodiny, od kterých řád předpokládá opatření</label>
        <div class="radek">${r.stupneOpatreni.map((s, i) => `<div class="pole"><label for="n-st${i}">${e(OPATRENI[s.druh].nazev)}</label><input id="n-st${i}" type="number" min="1" data-stupen="${i}" value="${s.odHodin}" style="width:120px"></div>`).join('')}</div>
        <div class="radek"><div class="pole"><label for="n-uz">Uzávěrka klasifikace</label><input id="n-uz" type="date" data-nast="uzaverkaKlasifikace" value="${r.uzaverkaKlasifikace}"></div>
        <div class="pole"><label for="n-dnes">Počítat ke dni (prázdné = dnes)</label><input id="n-dnes" type="date" data-kal="dnes" value="${S.nastaveni.kalendar.dnes}"></div></div>
      </div>
      <h2>Lhůty z předpisů</h2>
      <p class="uvod">Omluva do ${PREDPIS.lhutaOmluvyDny} kalendářních dnů (§ 67 odst. 1 školského zákona). Výzva ředitele po ${PREDPIS.dnuSouvisleNeomluvene} vyučovacích dnech bez omluvy, lhůta ${PREDPIS.lhutaVyzvyDny} dnů od doručení (§ 68 odst. 2). Tyto hodnoty se v aplikaci nemění.</p>
      <h2>Data školy</h2>
      <p class="uvod">Nahrajte soubory zaci.csv, ucitele.csv, tridy.csv, uvazky.csv, absence.csv, znamky.csv a případně opatreni.csv a podpora.csv. Data zůstanou jen v paměti tohoto okna a po zavření zmizí.</p>
      <div class="akce"><input type="file" multiple accept=".csv" data-zmena="import" aria-label="Soubory CSV">${S.vlastniData ? '<button class="tl tichy" data-akce="ukazka">Vrátit ukázková data</button>' : ''}</div>
      <h2>Formulace od AI</h2>
      <p class="uvod">Bez adresy služby píše agent návrhy ze šablon. Se službou umí formulaci vylepšit; jména žáků do ní neodcházejí a výsledek prochází kontrolou.</p>
      <div class="pole" style="max-width:760px"><label for="n-ai">Adresa služby v AWS</label><input id="n-ai" type="url" data-ai="adresa" value="${e(S.nastaveni.ai.adresa)}" placeholder="https://…lambda-url.eu-central-1.on.aws/" style="width:100%"></div>
      <h2>Návrhy a záznam</h2>
      <div class="akce"><button class="tl tichy" data-akce="smaz-frontu">Smazat návrhy a záznam v tomto prohlížeči</button></div>`;
  },
};

function detailAbsence(z, s) {
  const lim = S.nastaveni.skolniRad.limitAbsenceProcent;
  const meritko = Math.max(lim * 1.4, ...s.predmety.map((p) => p.procent));
  const ulozena = s.ulozena.map((o) => `${OPATRENI[o.druh]?.nazev ?? 'výzva ředitele'} (${cesky(o.datum)})`).join(', ');
  return `
    <div class="dva">
      <div class="tab-obal" style="background:none"><table>
        <thead><tr><th>Předmět</th><th class="c">Zameškáno</th><th class="c">Odučeno</th><th class="c">Podíl</th><th>Vůči limitu ${lim} %</th></tr></thead>
        <tbody>${s.predmety.map((p) => `<tr><td>${e(p.predmet)}</td><td class="c">${p.zameskano}</td><td class="c">${p.oduceno}</td>
          <td class="c ${p.stav === 'prekroceno' ? 'zle' : p.stav === 'blizi_se' ? 'pozor' : ''}">${p.procent.toFixed(0)} %</td>
          <td><div class="mira"><b class="${p.stav}" style="width:${Math.min(100, (p.procent / meritko) * 100)}%"></b><u style="left:${(lim / meritko) * 100}%"></u></div></td></tr>`).join('')}</tbody></table></div>
      <div>
        <dl class="udaje">
          <dt>Neomluveno</dt><dd>${s.neomluvene} h</dd>
          <dt>Bez omluvenky</dt><dd>${s.cekajici} h${s.cekajiciPoLhute ? `, z toho ${s.cekajiciPoLhute} h po lhůtě ${PREDPIS.lhutaOmluvyDny} dnů` : ''}</dd>
          <dt>Uložená opatření</dt><dd>${ulozena || 'žádná'}</dd>
        </dl>
        ${s.navrh ? `<div class="poznamka ${s.navrh.uklada === 'reditel' ? 'zle' : ''}">${e(s.navrh.duvod)}${s.navrh.uklada === 'reditel' ? ' Rozhoduje ředitel školy.' : ''}</div>` : ''}
        ${s.vyzva68 ? `<div class="poznamka zle">${s.souvisla.dnu} vyučovacích dnů bez omluvy v řadě (${cesky(s.souvisla.od)} až ${cesky(s.souvisla.do)}). Ředitel má žáka nebo zákonného zástupce písemně vyzvat (§ 68 odst. 2).</div>` : ''}
        <div class="akce" style="margin-top:14px">
          ${s.celkem ? tlacitkoNavrhu('absence_upozorneni', z.kod, 'Připravit zprávu o docházce') : ''}
          ${s.navrh ? tlacitkoNavrhu('opatreni', z.kod, 'Připravit oznámení opatření') : ''}
          ${s.vyzva68 ? tlacitkoNavrhu('vyzva_68', z.kod, 'Připravit výzvu ředitele') : ''}
          <button class="tl tichy" data-akce="pozvat" data-zak="${z.kod}">Pozvat k jednání</button>
        </div>
      </div>
    </div>`;
}

function detailUvazku(u) {
  const zaci = zaciTridy(u.trida);
  const mojeTrida = jeVedeni() || u.ucitel === kdo().kod;
  return `
    <h2>${e(u.predmet)}, třída ${e(u.trida)}</h2>
    <div class="tab-obal"><table>
      <thead><tr><th>Žák</th><th class="c">Známek</th><th class="c">Vážený průměr</th><th>Návrh agenta</th><th>Poznámka</th></tr></thead>
      <tbody>${zaci.map((z) => {
        const s = u.stavy.find((x) => x.zak === z.kod);
        const navrh = s.stav === 'nelze_hodnotit' ? '<span class="stitek zle">nelze hodnotit</span>'
          : s.navrh.naHrane ? `<span class="stitek pozor">na hraně ${s.navrh.moznosti.join(' / ')}, rozhodnete vy</span>` : `<span class="stitek">${s.navrh.stupen}</span>`;
        const pozn = [s.maloPodkladu ? 'málo známek' : '', s.absencePresLimit ? 'absence přes limit' : '', s.hroziNedostatecna ? 'hrozí nedostatečná' : ''].filter(Boolean).join(', ');
        return `<tr><td>${e(jmenoZaka(z))}</td><td class="c ${s.maloPodkladu ? 'pozor' : ''}">${s.pocet}</td><td class="c ${s.hroziNedostatecna ? 'zle' : ''}">${formatPrumeru(s.prumer)}</td><td>${navrh}</td><td>${pozn}</td></tr>`;
      }).join('')}</tbody></table></div>
    ${mojeTrida ? `<div class="akce" style="margin-top:14px"><button class="tl" data-akce="podklad" data-trida="${e(u.trida)}" data-predmet="${e(u.predmet)}">Připravit podklad ke klasifikační poradě</button></div>` : ''}`;
}

function tlacitkoPlanu(p) {
  const druh = p.druh === 'IVP' ? 'ivp' : 'plpp';
  const o = otevrenyNavrh(p.zak, druh);
  if (o) return `<button class="tl tichy" data-akce="otevri" data-id="${o.id}">Otevřít návrh ${o.id}</button>`;
  return `<button class="tl" data-akce="plan-podpory" data-zak="${p.zak}" data-druh="${p.druh}">Připravit návrh</button>`;
}

function nahledPlanu(n) {
  const r = n.rozvrh;
  return `
    <div class="poznamka ${r.rozdil < 0 ? 'zle' : 'info'}" style="margin-top:16px">${r.rozdil >= 0
      ? `Témata potřebují ${r.potreba} h, k dispozici je ${r.kDispozici} h. Rezerva ${r.rozdil} h.`
      : `Témata potřebují ${r.potreba} h, k dispozici je jen ${r.kDispozici} h. Chybí ${-r.rozdil} h; nezařazeno: ${r.nezarazeno.map((t) => `${e(t.nazev)} (${t.hodin} h)`).join(', ')}.`}</div>
    <div class="tab-obal"><table><thead><tr><th>Týden</th><th class="c">Hodin</th><th>Témata</th></tr></thead>
      <tbody>${r.tydny.map((t) => `<tr><td>${cesky(t.od)} – ${cesky(t.do)}</td><td class="c">${t.hodin}</td><td>${t.temata.map((x) => `${e(x.nazev)} (${x.hodin} h)`).join(', ') || '<span class="mensi">rezerva</span>'}</td></tr>`).join('')}</tbody></table></div>`;
}

function detailNavrhu(n, k) {
  const a = n.adresat;
  const smi = smiSchvalit(n, k);
  const aiDuvod = n.bezAi ? 'U tohoto dokumentu se formulace od AI nenabízí.' : !S.nastaveni.ai.adresa ? 'Služba AI není nastavená, text je ze šablony.' : '';
  const komu = a ? a.komu.map((x) => `${e(x.jmeno)} (${x.role})`).join(', ') : 'dokument, neodesílá se zprávou';
  const upravitelny = n.stav === 'navrh';
  return `
    <div class="akce" style="margin-bottom:14px"><button class="tl tichy" data-akce="zavri-navrh">Zpět na seznam</button><span class="stitek ${n.stav === 'navrh' ? 'pozor' : 'dobre'}">${STAVY[n.stav]}</span><span class="mensi">${n.id}, připravil ${e(n.autorJmeno)}</span></div>
    <h1>${e(n.nazev)}</h1>
    <div class="dva" style="margin-top:18px">
      <div>
        <label for="text-navrhu">Text ${upravitelny ? '(můžete upravit)' : ''}</label>
        <textarea id="text-navrhu" class="text-navrhu" data-text="${n.id}" ${upravitelny ? '' : 'readonly'}>${e(n.text)}</textarea>
        <div class="akce" style="margin-top:12px">
          ${upravitelny ? `<button class="tl hlavni-akce" data-akce="schval" data-id="${n.id}" ${smi ? '' : 'disabled'}>Schválit</button>
            <button class="tl" data-akce="vylepsi" data-id="${n.id}" ${aiDuvod || S.pracuje ? 'disabled' : ''}>${S.pracuje ? 'AI píše…' : 'Vylepšit formulaci'}</button>
            <button class="tl tichy" data-akce="zahod" data-id="${n.id}">Zahodit</button>` : ''}
          ${n.stav === 'schvaleno' ? `<button class="tl hlavni-akce" data-akce="kopiruj" data-id="${n.id}">Zkopírovat text</button>${V_RAMCI ? '' : '<button class="tl" data-akce="tisk">Vytisknout</button>'}<button class="tl tichy" data-akce="odeslano" data-id="${n.id}">Označit jako odeslané</button>` : ''}
        </div>
        ${upravitelny && !smi ? `<p class="mensi" style="margin-top:8px">${n.schvaluje === 'reditel' ? 'Tento návrh schvaluje ředitel školy. Přepněte roli na Ředitel.' : 'Tento návrh schvaluje třídní učitel nebo vedení.'}</p>` : ''}
        ${upravitelny && aiDuvod ? `<p class="mensi" style="margin-top:8px">${aiDuvod}</p>` : ''}
        ${n.kontrola && !n.kontrola.ok ? `<div class="poznamka zle">Formulace od AI neprošla kontrolou, zůstal původní text. ${n.kontrola.duvody.map(e).join(' ')}</div>` : ''}
      </div>
      <div class="karta">
        <dl class="udaje">
          <dt>Komu</dt><dd>${komu}</dd>
          <dt>Jak doručit</dt><dd>${e(n.kanal)}</dd>
          <dt>Schvaluje</dt><dd>${{ reditel: 'ředitel školy', zastupce: 'vedení školy', tridni: 'třídní učitel', ucitel: 'vyučující' }[n.schvaluje]}</dd>
          <dt>Opírá se o</dt><dd>${e(n.zdroj)}</dd>
          <dt>Text</dt><dd>${n.zdrojTextu === 'ai' ? 'formulace od AI, prošla kontrolou' : 'ze šablony'}</dd>
          ${n.schvalil ? `<dt>Schválil</dt><dd>${e(n.schvalil)}, ${casCesky(n.schvaleno)}</dd>` : ''}
        </dl>
        ${a?.kopieNaVyber.length && upravitelny ? `<label style="margin-top:14px;color:var(--ink)"><input type="checkbox" data-kopie="${n.id}" ${n.kopie ? 'checked' : ''}> Poslat kopii: ${a.kopieNaVyber.map((x) => `${e(x.jmeno)} (${x.role})`).join(', ')}</label>` : ''}
        ${n.kopie && !upravitelny && a?.kopieNaVyber.length ? `<p class="mensi" style="margin-top:10px">Kopie: ${a.kopieNaVyber.map((x) => e(x.jmeno)).join(', ')}</p>` : ''}
        ${(a?.poznamky ?? []).map((p) => `<div class="poznamka">${e(p)}</div>`).join('')}
      </div>
    </div>`;
}

// ---------- akce ----------

async function vylepsi(id) {
  const n = S.fronta.navrhy.find((x) => x.id === id);
  // Zpět ke značkám: do služby neodchází jméno žáka, třída ani podpis.
  let text = n.text;
  for (const [klic, hodnota] of Object.entries(n.hodnoty)) if (hodnota) text = text.split(hodnota).join(`[${klic}]`);
  const jmena = [...jmenaOsob(S.data.zaci), ...S.data.ucitele.map((u) => u.jmeno.replace(/^([A-Za-z]+\.\s*)+/, ''))];
  const nalez = zakryjJmena(text, jmena).nalezeno;
  if (nalez.length) {
    hlas(`Text obsahuje jména (${[...new Set(nalez)].join(', ')}). Do AI ho neposílám; upravte formulaci ručně, nebo jména odstraňte.`, true);
    return;
  }
  S.pracuje = true;
  vykresli();
  try {
    const odpoved = await fetch(S.nastaveni.ai.adresa.trim(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uloha: n.druh, text, fakta: n.fakta }),
    });
    const telo = await odpoved.json().catch(() => ({}));
    if (!odpoved.ok) throw new Error(telo.chyba || `Služba odpověděla chybou ${odpoved.status}.`);
    const zak = n.zak ? zakPodle(n.zak) : null;
    const kontrola = zkontrolujNavrh(telo.text, text, zak ? jmenaOsob([zak]) : []);
    if (!kontrola.ok) {
      n.kontrola = kontrola;
      hlas('Formulace od AI neprošla kontrolou. Zůstává původní text.', true);
    } else {
      upravNavrh(S.fronta, id, { text: dosadZnacky(telo.text, n.hodnoty), zdrojTextu: 'ai', kontrola }, kdo(), ted());
      hlas('Formulace je upravená. Přečtěte ji, než ji schválíte.');
    }
  } catch (chyba) {
    hlas(`AI se nepodařilo zavolat: ${chyba.message}`, true);
  } finally {
    S.pracuje = false;
    uloziste.uloz();
    vykresli();
  }
}

function vytvorZFormulare(druh) {
  const f = S.formular;
  if (druh === 'zapis_porady') {
    return zaloz(sablony.zapisZPorady({ ...f, ukoly: f.ukoly ?? [] }, kontextNavrhu('zastupce')));
  }
  const zak = zakPodle(f.zak);
  if (!zak) {
    hlas('Vyberte žáka, kterého se návrh týká.', true);
    return null;
  }
  const kontext = kontextNavrhu('tridni', zak.trida);
  return zaloz(druh === 'pozvanka' ? sablony.pozvanka(zak, f, kontext) : sablony.zapisZJednani(zak, f, kontext));
}

function spoctiPlan() {
  const f = S.formular;
  const moje = S.data.uvazky.filter((u) => jeVedeni() || u.ucitel === kdo().kod);
  const uvazek = moje.find((u) => `${u.trida}|${u.predmet}` === f.planUvazek) ?? moje[0];
  const { trida, predmet } = uvazek;
  const od = f.planOd ?? '2027-02-01';
  const doKdy = f.planDo ?? '2027-06-30';
  if (od > doKdy) throw new Error('Začátek období je až po jeho konci.');
  const text = document.getElementById('p-temata')?.value ?? f.planTemata ?? '';
  const rozvrh = rozvrhniTemata(ctiTemata(text), uvazek.hodinTydne, od, doKdy, S.nastaveni.kalendar);
  return { udaje: { predmet, trida, od, do: doKdy, hodinTydne: uvazek.hodinTydne }, rozvrh };
}

const AKCE = {
  pohled: (d) => { S.pohled = d.pohled; S.navrh = null; },
  role: (d) => { S.role = d.role; S.navrh = null; S.rozbaleny = null; S.uvazek = null; },
  trida: (d) => { S.trida = d.trida; S.rozbaleny = null; },
  rozbal: (d) => { S.rozbaleny = S.rozbaleny === d.zak ? null : d.zak; },
  uvazek: (d) => { S.uvazek = `${d.trida}|${d.predmet}`; S.pohled = 'hodnoceni'; },
  navrh: (d) => { zaloz(navrhProZaka(d.druh, d.zak)); },
  otevri: (d) => { S.navrh = d.id; S.pohled = 'fronta'; },
  'zavri-navrh': () => { S.navrh = null; },
  pozvat: (d) => { S.formular = { zak: d.zak }; S.druhFormulare = 'pozvanka'; S.pohled = 'zpravy'; },
  'druh-formulare': (d) => { S.druhFormulare = d.druh; },
  'vytvor-formular': (d) => { if (vytvorZFormulare(d.druh)) S.formular = {}; },
  podklad: (d) => {
    const u = vypocet().klasifikace.find((x) => x.trida === d.trida && x.predmet === d.predmet);
    const kontext = { ...kontextNavrhu('ucitel'), podpis: ucitelPodle(u.ucitel)?.jmeno ?? kdo().jmeno };
    const serazene = zaciTridy(u.trida).map((z) => u.stavy.find((s) => s.zak === z.kod));
    zaloz(sablony.podkladKeKlasifikaci(u, serazene, S.data.zaci, kontext));
  },
  'plan-podpory': (d) => {
    const zak = zakPodle(d.zak);
    const p = S.data.podpora.find((x) => x.zak === d.zak && x.druh === d.druh);
    const udaje = { druh: d.druh, od: p.od, potreby: p.duvod, metody: p.opatreni.split(';').map((x) => x.trim()).join('\n'), skolniRok: '2026/2027' };
    zaloz(sablony.planPodpory(zak, udaje, kontextNavrhu(d.druh === 'IVP' ? 'reditel' : 'tridni', zak.trida)));
  },
  'plan-nahled': () => { S.planNahled = spoctiPlan(); },
  'plan-uloz': () => {
    const n = S.planNahled ?? spoctiPlan();
    zaloz(sablony.tematickyPlanText(n.udaje, n.rozvrh, kontextNavrhu('ucitel')));
    S.planNahled = null;
  },
  schval: (d) => { schvalNavrh(S.fronta, d.id, kdo(), ted()); hlas('Schváleno. Text teď můžete zkopírovat nebo vytisknout.'); },
  zahod: (d) => { zahodNavrh(S.fronta, d.id, kdo(), ted()); S.navrh = null; },
  odeslano: (d) => { oznacOdeslano(S.fronta, d.id, kdo(), ted()); hlas('Označeno jako odeslané.'); },
  kopiruj: async (d) => {
    const n = S.fronta.navrhy.find((x) => x.id === d.id);
    try {
      await navigator.clipboard.writeText(n.text);
      hlas('Text je ve schránce.');
    } catch {
      document.getElementById('text-navrhu')?.select();
      hlas('Text je označený, zkopírujte ho klávesami Ctrl+C.');
    }
  },
  tisk: () => window.print(),
  vylepsi: (d) => { vylepsi(d.id); },
  ukazka: () => { S.data = nactiData(UKAZKA); S.vlastniData = false; S.nastaveni.kalendar.dnes = VYCHOZI_NASTAVENI.kalendar.dnes; S.verze += 1; },
  'smaz-frontu': () => { S.fronta = prazdnaFronta(); S.navrh = null; hlas('Návrhy a záznam jsou smazané.'); },
};

koren.addEventListener('click', async (udalost) => {
  const cil = udalost.target.closest('[data-akce]');
  if (!cil || cil.disabled) return;
  try {
    await AKCE[cil.dataset.akce]?.(cil.dataset);
  } catch (chyba) {
    hlas(chyba.message, true);
  }
  uloziste.uloz();
  vykresli();
});

koren.addEventListener('keydown', (udalost) => {
  if ((udalost.key === 'Enter' || udalost.key === ' ') && udalost.target.matches('tr[data-akce]')) {
    udalost.preventDefault();
    udalost.target.click();
  }
});

// Psaní do polí jen ukládá hodnotu; obrazovka se nepřekresluje, aby neutekl kurzor.
koren.addEventListener('input', (udalost) => {
  const d = udalost.target.dataset;
  if (d.pole) S.formular[d.pole] = udalost.target.value;
  if (d.ukol) {
    S.formular.ukoly ??= [{}, {}, {}];
    S.formular.ukoly[Number(d.ukol)][d.cast] = udalost.target.value;
  }
  if (d.text) {
    const n = S.fronta.navrhy.find((x) => x.id === d.text);
    if (n && n.stav === 'navrh') n.text = udalost.target.value;
  }
});

koren.addEventListener('change', async (udalost) => {
  const cil = udalost.target;
  const d = cil.dataset;
  let chybaPole = false;
  try {
    if (d.text) {
      upravNavrh(S.fronta, d.text, { text: cil.value }, kdo(), ted());
    } else if (d.kopie) {
      S.fronta.navrhy.find((x) => x.id === d.kopie).kopie = cil.checked;
    } else if (d.zmena === 'osoba') {
      S.osoba = cil.value;
      S.rozbaleny = null;
      S.uvazek = null;
      S.trida = null;
    } else if (d.nast) {
      S.nastaveni.skolniRad[d.nast] = cil.type === 'number' ? Number(cil.value) : cil.value;
      S.verze += 1;
    } else if (d.stupen) {
      S.nastaveni.skolniRad.stupneOpatreni[Number(d.stupen)].odHodin = Number(cil.value);
      S.verze += 1;
    } else if (d.kal) {
      S.nastaveni.kalendar[d.kal] = cil.value;
      S.verze += 1;
    } else if (d.ai) {
      S.nastaveni.ai[d.ai] = cil.value.trim();
    } else if (d.zmena === 'import') {
      const soubory = {};
      for (const s of cil.files) soubory[s.name.replace(/\.csv$/i, '').toLowerCase()] = await s.text();
      S.data = nactiData(soubory);
      S.vlastniData = true;
      S.nastaveni.kalendar.dnes = '';
      S.fronta = prazdnaFronta();
      S.verze += 1;
      hlas(`Nahráno: ${S.data.zaci.length} žáků, ${S.data.absence.length} záznamů absence, ${S.data.znamky.length} známek.`);
    } else if (d.pole === 'planUvazek') {
      // Jiný předmět: zahodit náhled i rozepsaná témata, nabídne se příklad pro nový předmět.
      S.planNahled = null;
      delete S.formular.planTemata;
    } else if (d.pole === 'zak') {
      S.planNahled = null;
    } else {
      return;
    }
  } catch (chyba) {
    hlas(chyba.message, true);
    chybaPole = true;
  }
  uloziste.uloz();
  // Po opuštění textového pole se nepřekresluje: kliknutí na tlačítko, které
  // pole opustilo, by jinak přišlo na prvek, který už na stránce není.
  if (cil.tagName === 'SELECT' || cil.type === 'file' || chybaPole) vykresli();
});

vykresli();
