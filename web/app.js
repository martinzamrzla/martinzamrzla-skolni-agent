// Nuharis Školní agent – aplikace v prohlížeči. Data, návrhy i oprávnění jsou
// na serveru; tady je jen obrazovka. Změny od ostatních přicházejí proudem
// událostí a obrazovka se sama obnoví.

import { cesky, den, vyucovaciDny } from './core/datum.js';
import { OPATRENI, PREDPIS, dnesniDatum } from './core/nastaveni.js';
import { priznakyAbsence } from './core/absence.js';
import { formatPrumeru } from './core/hodnoceni.js';
import { ctiTemata, rozvrhniTemata } from './core/plan.js';
import { sestavUkoly, spocitejVse, ukolyPro } from './core/ukoly.js';
import { STAVY, smiSchvalit } from './core/fronta.js';

const koren = document.getElementById('aplikace');
// Ve vloženém náhledu (rámec jiné stránky) prohlížeč tisk nepovolí; tlačítko se tam neukazuje.
const V_RAMCI = window.self !== window.top;

// Veřejná ukázka: kód vlastní kopie školy je v adrese (?skola=…). Panel předvedení
// má v adrese i osobu (?predvedeni=U03) a přihlásí se za ni sám.
const ADRESA = new URLSearchParams(location.search);
const KOD_SKOLY = ADRESA.get('skola') ?? '';
const PREDVEDENI = ADRESA.get('predvedeni') ?? '';
// V ukázce drží přihlášení karta prohlížeče, ne cookie: dvě karty tak mohou být dvě osoby.
const MISTO_KLICE = `sa-relace:${KOD_SKOLY}:${PREDVEDENI}`;
let klicRelace = '';
try {
  klicRelace = sessionStorage.getItem(MISTO_KLICE) ?? '';
} catch {
  /* bez úložiště karty platí klíč jen do obnovení stránky */
}
// V panelu předvedení se šetří místem: značka je už v záhlaví stránky nad panely.
if (PREDVEDENI) document.body.classList.add('v-panelu');
function ulozKlic(klic) {
  klicRelace = klic;
  try {
    if (klic) sessionStorage.setItem(MISTO_KLICE, klic);
    else sessionStorage.removeItem(MISTO_KLICE);
  } catch {
    /* viz výše */
  }
}

const S = {
  obrazovka: 'nacitani', // nacitani | prihlaseni | heslo | aplikace
  verejne: null,
  ja: null,
  login: null,
  rezim: 'ukazka',
  ai: false,
  prazdna: false,
  nastaveni: null,
  data: null,
  verzeDat: 0,
  fronta: { navrhy: [], zaznam: [] },
  verzeFronty: 0,
  spojeni: 'ceka',
  pritomni: { pocet: 1 },
  rozepsano: {},
  // Verze návrhu, ze které rozepsaná úprava vychází. Když ji mezitím někdo
  // změní, server úpravu odmítne a cizí práce se nepřepíše.
  zaklad: {},
  kontroly: {},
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

// ---------- spojení se serverem ----------

async function api(metoda, cesta, telo) {
  const odpoved = await fetch(cesta, {
    method: metoda,
    credentials: 'same-origin',
    headers: {
      ...(metoda === 'GET' ? {} : { 'content-type': 'application/json', 'x-skolni-agent': '1' }),
      ...(KOD_SKOLY ? { 'x-skola': KOD_SKOLY } : {}),
      ...(klicRelace ? { 'x-relace': klicRelace } : {}),
    },
    body: metoda === 'GET' ? undefined : JSON.stringify(telo ?? {}),
  });
  const data = await odpoved.json().catch(() => ({}));
  if (!odpoved.ok) {
    const chyba = new Error(data.chyba || `Server odpověděl chybou ${odpoved.status}.`);
    chyba.stav = odpoved.status;
    chyba.duvod = data.duvod;
    throw chyba;
  }
  return data;
}

// Zápisy jdou na server jeden po druhém, aby každý nesl aktuální verzi návrhu.
let rada = Promise.resolve();
function zapis(prace) {
  const vysledek = rada.then(prace);
  rada = vysledek.catch(() => {});
  return vysledek;
}

async function nactiJa() {
  const d = await api('GET', '/api/ja');
  Object.assign(S, { ja: d.ja, login: d.login, rezim: d.rezim, ai: d.ai, prazdna: d.prazdna, nahravani: d.nahravani, piskoviste: d.piskoviste, nastaveni: d.nastaveni, musiZmenit: d.musiZmenit });
  S.verze += 1;
}
async function nactiData() {
  const d = await api('GET', '/api/data');
  S.data = d.data;
  S.verzeDat = d.verze;
  S.verze += 1;
}
async function nactiFrontu() {
  const d = await api('GET', '/api/fronta');
  S.fronta = { navrhy: d.navrhy, zaznam: d.zaznam };
  S.verzeFronty = d.verze;
}

let proud = null;
function pripojUdalosti() {
  proud?.close();
  // K proudu událostí prohlížeč neumí přidat hlavičky, proto jde klíč karty v adrese.
  proud = new EventSource(klicRelace ? `/api/udalosti?skola=${encodeURIComponent(KOD_SKOLY)}&relace=${encodeURIComponent(klicRelace)}` : '/api/udalosti');
  const priUdalosti = (typ, prace) =>
    proud.addEventListener(typ, async (u) => {
      try {
        await prace(JSON.parse(u.data));
      } catch (chyba) {
        if (odhlasen(chyba)) return naPrihlaseni();
      }
      return vykresli();
    });
  proud.onopen = () => {
    S.spojeni = 'ok';
    vykresli();
  };
  // Prohlížeč se připojuje znovu sám. Když mezitím vypršelo přihlášení, vrátíme se na úvod.
  proud.onerror = async () => {
    S.spojeni = 'ztraceno';
    vykresli();
    try {
      await api('GET', '/api/ja');
    } catch (chyba) {
      if (odhlasen(chyba)) naPrihlaseni();
    }
  };
  // Po (znovu)připojení server řekne aktuální verze; co uteklo, se dočte.
  priUdalosti('stav', async (d) => {
    if (d.verzeDat !== S.verzeDat) await Promise.all([nactiJa(), nactiData()]);
    if (d.verzeFronty !== S.verzeFronty) await nactiFrontu();
  });
  priUdalosti('fronta', async (d) => {
    await nactiFrontu();
    if (d.oznameni) hlas(d.oznameni);
  });
  priUdalosti('data', nactiData);
  priUdalosti('nastaveni', nactiJa);
  priUdalosti('pritomni', (d) => {
    S.pritomni = d;
  });
}

// Přihlášení přestalo platit, nebo ukázková kopie školy mezitím zanikla.
const odhlasen = (chyba) => chyba.stav === 401 || chyba.duvod === 'skola';

async function naPrihlaseni() {
  proud?.close();
  proud = null;
  S.ja = null;
  try {
    S.verejne = await api('GET', `/api/verejne${KOD_SKOLY ? `?skola=${encodeURIComponent(KOD_SKOLY)}` : ''}`);
  } catch (chyba) {
    if (chyba.duvod !== 'skola') throw chyba;
    // Kopie školy z adresy už neexistuje: nabídnout založení nové.
    S.verejne = { rezim: 'ukazka', piskoviste: true, zalozit: true, vyprselo: true };
  }
  S.obrazovka = S.verejne.zalozit ? 'uvod' : 'prihlaseni';
  vykresli();
}

async function prihlasOsobu(osoba) {
  const r = await api('POST', '/api/prihlaseni', { osoba, skola: KOD_SKOLY, bezCookie: true });
  ulozKlic(r.klic);
}

async function start() {
  try {
    await nactiJa();
  } catch (chyba) {
    if (!PREDVEDENI || chyba.duvod === 'skola') return naPrihlaseni();
    // Panel předvedení se za svou osobu přihlásí sám.
    try {
      await prihlasOsobu(PREDVEDENI);
      await nactiJa();
    } catch {
      return naPrihlaseni();
    }
  }
  if (S.musiZmenit) {
    S.obrazovka = 'heslo';
    return vykresli();
  }
  await Promise.all([nactiData(), nactiFrontu()]);
  S.obrazovka = 'aplikace';
  S.pohled = 'prehled';
  pripojUdalosti();
  return vykresli();
}

// ---------- pomůcky ----------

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
const casCesky = (isoCas) => new Date(isoCas).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const zakPodle = (kod) => S.data.zaci.find((z) => z.kod === kod);
const ucitelPodle = (kod) => S.data.ucitele.find((u) => u.kod === kod);
const navrhPodle = (id) => S.fronta.navrhy.find((n) => n.id === id);
const jmenoZaka = (z) => `${z.prijmeni} ${z.jmeno}`;
const zaciTridy = (trida) => S.data.zaci.filter((z) => z.trida === trida).sort((a, b) => jmenoZaka(a).localeCompare(jmenoZaka(b), 'cs'));
const NAZVY_ROLI = { ucitel: 'učitel', zastupce: 'zástupce ředitele', reditel: 'ředitel školy' };
const KDO_SCHVALUJE = { reditel: 'ředitel školy', zastupce: 'vedení školy', tridni: 'třídní učitel', ucitel: 'vyučující' };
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

const kdo = () => S.ja;
const jeVedeni = () => S.ja.role !== 'ucitel';
const viditelneTridy = () => (jeVedeni() ? S.data.tridy.map((t) => t.trida) : S.ja.tridy);

function hlas(text, zle = false) {
  S.hlaska = { text, zle };
  clearTimeout(hlas.casovac);
  hlas.casovac = setTimeout(() => {
    S.hlaska = null;
    vykresli();
  }, 7000);
}

const otevrenyNavrh = (zak, druh) => S.fronta.navrhy.find((n) => n.zak === zak && n.druh === druh && (n.stav === 'navrh' || n.stav === 'schvaleno'));

// ---------- obrazovka ----------

// Dokud uživatel drží tlačítko myši, obrazovka se nepřekresluje: kliknutí by
// jinak mohlo přijít na prvek, který mezitím zmizel (třeba když dorazí změna od kolegy).
let drziMys = false;
let prekresluji = false;
let cekaVykresleni = false;
window.addEventListener('pointerdown', () => { drziMys = true; }, true);
for (const typ of ['pointerup', 'pointercancel']) {
  window.addEventListener(typ, () => {
    drziMys = false;
    if (cekaVykresleni) setTimeout(vykresli, 0);
  }, true);
}

function vykresli() {
  if (drziMys) {
    cekaVykresleni = true;
    return;
  }
  cekaVykresleni = false;
  // Rozepsané pole si po překreslení nechá kurzor.
  const aktivni = document.activeElement;
  const idPole = aktivni && aktivni !== document.body ? aktivni.id : '';
  const vyber = idPole && typeof aktivni.selectionStart === 'number' ? [aktivni.selectionStart, aktivni.selectionEnd] : null;
  const posun = window.scrollY;

  // Některé prohlížeče při odstranění rozepsaného pole ohlásí „změnu“. Ta se
  // během překreslení nepočítá: ukládá se, až když uživatel pole sám opustí.
  prekresluji = true;
  try {
    koren.innerHTML = OBRAZOVKY[S.obrazovka]();
  } finally {
    prekresluji = false;
  }

  if (idPole) {
    const pole = document.getElementById(idPole);
    if (pole) {
      pole.focus({ preventScroll: true });
      if (vyber) {
        try {
          pole.setSelectionRange(vyber[0], vyber[1]);
        } catch {
          /* pole bez výběru textu */
        }
      }
    }
  }
  window.scrollTo(0, posun);
}

const odkazSkoly = () => `${location.origin}/?skola=${encodeURIComponent(KOD_SKOLY)}`;
const znacka = '<div class="znacka"><img src="logo.png" alt=""><div><b>NUHARIS</b><span>Školní agent</span></div></div>';
const hlaskaHtml = () => (S.hlaska ? `<div class="hlaska ${S.hlaska.zle ? 'zle' : ''}" role="status">${e(S.hlaska.text)}</div>` : '');

const OBRAZOVKY = {
  nacitani: () => `<div class="uvodni">${znacka}<p class="mensi">Načítám…</p></div>`,

  uvod: () => `<div class="uvodni uzsi">${znacka}
    <h1>Školní agent: ukázka</h1>
    <p class="uvod">Agent projde docházku, známky a termíny smyšleného gymnázia, vybere, co potřebuje zásah člověka, a připraví k tomu návrh textu. Učitel návrh upraví, ředitel schválí. Co jeden udělá, druhý vidí hned.</p>
    ${S.verejne.vyprselo ? '<div class="poznamka">Vaše předchozí ukázková škola se po hodině bez použití smazala. Založte si novou.</div>' : ''}
    <div class="volby dve">
      <button class="osoba-volba velka" data-akce="zaloz-skolu" data-kam="predvedeni"><b>Spustit předvedení</b><span>Učitelka a ředitelka vedle sebe na jedné obrazovce, s krátkým návodem.</span></button>
      <button class="osoba-volba velka" data-akce="zaloz-skolu" data-kam="sam"><b>Projít si agenta v jedné roli</b><span>Vyberete si učitele, zástupce nebo ředitele a projdete všechny moduly.</span></button>
    </div>
    <p class="mensi" style="margin-top:22px">Dostanete vlastní kopii smyšlené školy, do které vám nikdo cizí nevidí. Po hodině bez použití se smaže. Všechna jména jsou vymyšlená.</p>
  </div>${hlaskaHtml()}`,

  prihlaseni() {
    const v = S.verejne;
    if (v.rezim === 'ukazka') {
      const tlacitko = (o) => `<button class="osoba-volba" data-akce="prihlas-osobu" data-osoba="${e(o.kod)}"><b>${e(o.jmeno)}</b><span>${o.funkce === 'reditel' ? 'ředitel školy' : o.funkce === 'zastupce' ? 'zástupce ředitele' : o.tridy.length ? `třídní ${e(o.tridy.join(', '))}` : 'učitel'}</span></button>`;
      const vedeni = v.osoby.filter((o) => o.funkce);
      const ucitele = v.osoby.filter((o) => !o.funkce);
      return `<div class="uvodni">${znacka}
        <h1>Kdo se přihlašuje?</h1>
        <p class="uvod">Ukázkový režim: ${e(v.skola)}, přihlášení bez hesla. Otevřete aplikaci ve dvou kartách, v jedné jako učitel a ve druhé jako ředitel. Co jeden udělá, druhý hned uvidí.</p>
        ${KOD_SKOLY ? `<div class="karta odkaz-skoly"><div><b>Odkaz na tuto školu</b><span class="mensi">Kdo ho otevře, třeba kolega na jiném počítači, pracuje ve stejné škole jako vy.</span><code>${e(odkazSkoly())}</code></div>
          <div class="akce"><button class="tl" data-akce="kopiruj-odkaz">Zkopírovat odkaz</button><a class="tl tichy" href="/predvedeni.html?skola=${encodeURIComponent(KOD_SKOLY)}">Předvedení ve dvou panelech</a></div></div>` : ''}
        <h2>Vedení školy</h2><div class="volby">${vedeni.map(tlacitko).join('')}</div>
        <h2>Učitelé</h2><div class="volby">${ucitele.map(tlacitko).join('')}</div>
      </div>${hlaskaHtml()}`;
    }
    return `<div class="uvodni uzka">${znacka}
      <h1>Přihlášení</h1>
      <p class="uvod">${e(v.skola)}</p>
      <form data-formular="prihlaseni" class="karta">
        <div class="pole"><label for="p-login">Přihlašovací jméno</label><input id="p-login" name="login" type="text" autocomplete="username" required style="width:100%"></div>
        <div class="pole"><label for="p-heslo">Heslo</label><input id="p-heslo" name="heslo" type="password" autocomplete="current-password" required style="width:100%"></div>
        <button class="tl hlavni-akce" type="submit">Přihlásit se</button>
      </form></div>${hlaskaHtml()}`;
  },

  heslo: () => `<div class="uvodni uzka">${znacka}
    <h1>Nastavte si vlastní heslo</h1>
    <p class="uvod">První heslo jste dostali od správce. Než budete pokračovat, zvolte si vlastní, aspoň 10 znaků.</p>
    ${formularHesla()}</div>${hlaskaHtml()}`,

  aplikace() {
    const k = kdo();
    const v = vypocet();
    const moje = ukolyPro(v.ukoly, k);
    const keSchvaleni = S.fronta.navrhy.filter((n) => n.stav === 'navrh' && smiSchvalit(n, k)).length;
    const polozka = (id, nazev, pocet) =>
      `<button data-akce="pohled" data-pohled="${id}" ${S.pohled === id ? 'aria-current="page"' : ''}>${nazev}${pocet ? `<span class="pocet">${pocet}</span>` : ''}</button>`;
    const otevreny = navrhPodle(S.navrh);
    const spojeni = { ok: 'Změny chodí průběžně', ztraceno: 'Spojení přerušeno, obnovuji', ceka: 'Připojuji' }[S.spojeni];
    return `
    <div class="ram">
      <nav class="bok" aria-label="Moduly">
        ${znacka}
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
        <p class="pata">${S.rezim === 'ukazka' ? 'Ukázkový režim: smyšlená škola a smyšlená jména.' : e(S.nastaveni.skola.nazev)}<br>Verze 0.2</p>
      </nav>
      <main class="hlavni">
        <div class="kdo">
          <div class="osoba"><b style="color:var(--ink)">${e(k.jmeno)}</b><span>${NAZVY_ROLI[k.role]}${k.tridy.length ? `, třídní ${e(k.tridy.join(', '))}` : ''}</span>
            ${PREDVEDENI ? '' : `<button class="tl tichy maly" data-akce="odhlas">${S.rezim === 'ukazka' ? 'Přepnout osobu' : 'Odhlásit'}</button>`}</div>
          <div class="osoba">
            <span class="spojeni ${S.spojeni}" title="${S.pritomni.jmena ? e(S.pritomni.jmena.join(', ')) : ''}"><i></i>${spojeni}. Právě přihlášeno: ${S.pritomni.pocet}</span>
            <span>stav k ${cesky(v.dnes)}</span>
          </div>
        </div>
        ${S.prazdna ? '<div class="poznamka">Škola zatím nemá nahraná data. Vedení je nahraje v Nastavení.</div>' : ''}
        ${POHLEDY[S.pohled](k, v, moje)}
      </main>
    </div>
    ${hlaskaHtml()}
    <pre class="tisk">${otevreny ? e(otevreny.text) : ''}</pre>`;
  },
};

function formularHesla() {
  return `<form data-formular="heslo" class="karta" style="max-width:420px">
    <div class="pole"><label for="h-stare">Dosavadní heslo</label><input id="h-stare" name="stare" type="password" autocomplete="current-password" required style="width:100%"></div>
    <div class="pole"><label for="h-nove">Nové heslo (aspoň 10 znaků)</label><input id="h-nove" name="nove" type="password" autocomplete="new-password" minlength="10" required style="width:100%"></div>
    <button class="tl hlavni-akce" type="submit">Uložit heslo</button></form>`;
}

function tlacitkoNavrhu(druh, zak, popis) {
  const o = otevrenyNavrh(zak, druh);
  if (o) return `<button class="tl tichy" data-akce="otevri" data-id="${o.id}">Otevřít návrh ${o.id}</button>`;
  return `<button class="tl" data-akce="navrh" data-druh="${druh}" data-zak="${e(zak)}">${popis}</button>`;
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
        ? `Vaše třída: ${e(k.tridy.join(', '))}. Agent prošel docházku, známky a termíny a vybral, co potřebuje váš zásah.`
        : 'Agent prošel docházku a známky ve vašich předmětech a vybral, co potřebuje váš zásah.';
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
    if (!tridy.length) return `<h1>Absence a opatření</h1><p class="prazdno">Nejste třídním učitelem žádné třídy. Docházku ve svých předmětech najdete v Hodnocení.</p>`;
    const trida = tridy.includes(S.trida) ? S.trida : tridy[0];
    const dny = vyucovaciDny(S.nastaveni.kalendar.pololetiOd, v.dnes, S.nastaveni.kalendar);
    const radky = zaciTridy(trida).map((z) => {
      const s = v.souhrny.get(z.kod);
      const pas = dny.map((d, i) => {
        const stav = s.dny.get(d) ?? '';
        const pondeli = i > 0 && den(d).getUTCDay() < den(dny[i - 1]).getUTCDay();
        return `<i class="${e(stav)}${pondeli ? ' po' : ''}"></i>`;
      }).join('');
      const priznaky = priznakyAbsence(s);
      const otevreno = S.rozbaleny === z.kod;
      return `
        <tr class="klik ${otevreno ? 'otevreny' : ''}" data-akce="rozbal" data-zak="${e(z.kod)}" tabindex="0" aria-expanded="${otevreno}">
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
      ${tridy.length > 1 ? `<div class="zalozky">${tridy.map((t) => `<button data-akce="trida" data-trida="${e(t)}" aria-pressed="${t === trida}">${e(t)}</button>`).join('')}</div>` : ''}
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

  zpravy() {
    const druhy = { pozvanka: 'Pozvánka k jednání', zapis_jednani: 'Zápis z jednání', ...(jeVedeni() ? { zapis_porady: 'Zápis z porady' } : {}) };
    const druh = druhy[S.druhFormulare] ? S.druhFormulare : 'pozvanka';
    const f = S.formular;
    const tridy = viditelneTridy();
    if (!tridy.length) return `<h1>Zprávy a zápisy</h1><p class="prazdno">Pozvánky a zápisy z jednání připravuje třídní učitel nebo vedení školy.</p>`;
    const vyberZaka = `<div class="pole"><label for="f-zak">Žák</label><select id="f-zak" data-pole="zak">
      <option value="">Vyberte žáka</option>
      ${tridy.map((t) => `<optgroup label="${e(t)}">${zaciTridy(t).map((z) => `<option value="${e(z.kod)}" ${f.zak === z.kod ? 'selected' : ''}>${e(jmenoZaka(z))}</option>`).join('')}</optgroup>`).join('')}</select></div>`;
    const pole = (id, popis, typ = 'text', radku = 0, napoveda = '') =>
      `<div class="pole"><label for="f-${id}">${popis}</label>${radku
        ? `<textarea id="f-${id}" data-pole="${id}" rows="${radku}" placeholder="${e(napoveda)}">${e(f[id])}</textarea>`
        : `<input id="f-${id}" type="${typ}" data-pole="${id}" value="${e(f[id])}" placeholder="${e(napoveda)}">`}</div>`;
    let telo = '';
    if (druh === 'pozvanka') {
      telo = `${vyberZaka}${pole('duvod', 'Důvod jednání', 'text', 2, 'například opakované pozdní příchody')}
        <div class="radek">${pole('termin', 'Termín', 'text', 0, 'například 3. 12. 2026 v 15:30')}${pole('misto', 'Místo', 'text', 0, 'kabinet, číslo dveří')}</div>`;
    } else if (druh === 'zapis_jednani') {
      telo = `${vyberZaka}<div class="radek">${pole('datum', 'Datum', 'date')}${pole('pritomni', 'Přítomni', 'text', 0, 'kdo se jednání účastnil')}</div>
        ${pole('duvod', 'Důvod jednání (každý bod na nový řádek)', 'text', 2)}${pole('prubeh', 'Průběh', 'text', 4)}${pole('zavery', 'Závěry a dohodnuté kroky', 'text', 3)}`;
    } else {
      const ukoly = f.ukoly ?? [{}, {}, {}];
      telo = `<div class="radek">${pole('nazev', 'Název porady', 'text', 0, 'pedagogická rada')}${pole('datum', 'Datum', 'date')}</div>
        ${pole('pritomni', 'Přítomni')}${pole('body', 'Projednáno (každý bod na nový řádek)', 'text', 4)}${pole('usneseni', 'Usnesení', 'text', 3)}
        <label>Úkoly</label>
        ${ukoly.map((u, i) => `<div class="radek">
          <div class="pole" style="flex:3 1 240px"><input id="f-uk-co-${i}" type="text" aria-label="Úkol ${i + 1}" data-ukol="${i}" data-cast="co" value="${e(u.co)}" placeholder="Co je potřeba udělat"></div>
          <div class="pole"><input id="f-uk-kdo-${i}" type="text" aria-label="Kdo" data-ukol="${i}" data-cast="kdo" value="${e(u.kdo)}" placeholder="Kdo"></div>
          <div class="pole"><input id="f-uk-termin-${i}" type="date" aria-label="Termín" data-ukol="${i}" data-cast="termin" value="${e(u.termin)}"></div></div>`).join('')}`;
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
    const uvazky = S.data.uvazky.filter((u) => jeVedeni() || u.ucitel === k.kod);
    const f = S.formular;
    const stavText = { po_terminu: 'po termínu', blizi_se: 'blíží se', v_terminu: 'v termínu' };
    return `
      <h1>Plány a podpora žáků</h1>
      <h2>Individuální vzdělávací plány a plány pedagogické podpory</h2>
      ${v.podpora.length ? `<div class="tab-obal"><table>
        <thead><tr><th>Žák</th><th>Plán</th><th>Důvod</th><th>Co udělat</th><th>Termín</th><th></th></tr></thead>
        <tbody>${v.podpora.map((p) => {
          const z = zakPodle(p.zak);
          return `<tr><td>${e(jmenoZaka(z))}, ${e(z.trida)}</td><td>${e(p.druh)}, ${e(p.stupen)}. stupeň</td><td>${e(p.duvod)}</td><td>${e(p.co)}</td>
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
          <textarea id="p-temata" data-pole="planTemata" rows="7" placeholder="Kinematika hmotného bodu; 10">${e(temataPlanu(uvazky))}</textarea></div>
        <div class="akce"><button class="tl" data-akce="plan-nahled">Rozvrhnout do týdnů</button>${S.planNahled ? '<button class="tl hlavni-akce" data-akce="plan-uloz">Uložit jako návrh</button>' : ''}</div>
        ${S.planNahled ? nahledPlanu(S.planNahled) : ''}</div>` : '<p class="prazdno">V datech nemáte žádný předmět.</p>'}`;
  },

  fronta(k) {
    const otevreny = navrhPodle(S.navrh);
    if (otevreny) return detailNavrhu(otevreny, k);
    const navrhy = S.fronta.navrhy;
    return `
      <h1>Ke schválení</h1>
      <p class="uvod">Žádný text neodchází sám. Návrh otevřete, upravíte a schválíte. Schválený text zkopírujete do Bakalářů nebo vytisknete. Seznam je společný: co připraví kolega, uvidíte hned.</p>
      ${navrhy.length ? `<div class="tab-obal"><table>
        <thead><tr><th>Číslo</th><th>Návrh</th><th>Týká se</th><th>Stav</th><th>Schvaluje</th><th>Připravil(a)</th></tr></thead>
        <tbody>${navrhy.map((n) => {
          const z = n.zak ? zakPodle(n.zak) : null;
          return `<tr class="klik" data-akce="otevri" data-id="${n.id}" tabindex="0">
          <td>${n.id}</td><td>${e(n.nazev)}</td><td>${z ? `${e(jmenoZaka(z))}, ${e(n.trida)}` : e(n.trida ?? 'škola')}</td>
          <td><span class="stitek ${n.stav === 'navrh' ? 'pozor' : n.stav === 'zahozeno' ? '' : 'dobre'}">${STAVY[n.stav]}</span></td>
          <td>${KDO_SCHVALUJE[n.schvaluje]}</td><td>${e(n.autorJmeno)}</td></tr>`;
        }).join('')}</tbody></table></div>`
        : '<p class="prazdno">Zatím tu není žádný návrh. Začněte v přehledu „Co čeká na vás“.</p>'}`;
  },

  zaznam() {
    const z = S.fronta.zaznam;
    return `
      <h1>Záznam</h1>
      <p class="uvod">Kdo návrh založil, upravil, schválil a odeslal. Texty zpráv se do záznamu neukládají.${jeVedeni() ? '' : ' Vidíte záznamy k návrhům, ke kterým máte přístup.'}</p>
      ${z.length ? `<div class="tab-obal"><table><thead><tr><th>Kdy</th><th>Kdo</th><th>Co</th><th>Návrh</th><th>Třída</th></tr></thead>
        <tbody>${z.map((r) => `<tr><td>${casCesky(r.cas)}</td><td>${e(r.kdo)} (${NAZVY_ROLI[r.role]})</td><td>${e(r.akce)}</td><td>${e(r.navrh)}</td><td>${e(r.trida)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="prazdno">Záznam je prázdný.</p>'}`;
  },

  nastaveni() {
    const r = S.nastaveni.skolniRad;
    const zamek = jeVedeni() ? '' : 'disabled';
    const cislo = (cesta, popis, hodnota, krok = 1) => `<div class="pole"><label for="n-${cesta}">${popis}</label><input id="n-${cesta}" type="number" step="${krok}" min="0" data-nast="${cesta}" value="${hodnota}" style="width:120px" ${zamek}></div>`;
    return `
      <h1>Nastavení</h1>
      <h2>Školní řád</h2>
      <p class="uvod">${jeVedeni() ? 'Tyto hodnoty platí pro celou školu a změna se hned projeví všem. Přednastavený je ukázkový řád; před ostrým provozem je přepište podle svého.' : 'Tyto hodnoty platí pro celou školu. Upravuje je vedení školy.'}</p>
      <div class="karta" style="max-width:760px">
        <div class="radek">${cislo('limitAbsenceProcent', 'Limit absence v předmětu (%)', r.limitAbsenceProcent)}${cislo('minZnamek', 'Nejmenší počet známek', r.minZnamek)}${cislo('hroziNedostatecnaOd', 'Hrozí nedostatečná od průměru', r.hroziNedostatecnaOd, 0.1)}</div>
        <label>Neomluvené hodiny, od kterých řád předpokládá opatření</label>
        <div class="radek">${r.stupneOpatreni.map((s, i) => `<div class="pole"><label for="n-st${i}">${e(OPATRENI[s.druh].nazev)}</label><input id="n-st${i}" type="number" min="1" data-stupen="${i}" value="${s.odHodin}" style="width:120px" ${zamek}></div>`).join('')}</div>
        <div class="radek"><div class="pole"><label for="n-uz">Uzávěrka klasifikace</label><input id="n-uz" type="date" data-nast="uzaverkaKlasifikace" value="${r.uzaverkaKlasifikace}" ${zamek}></div>
        <div class="pole"><label for="n-dnes">Počítat ke dni (prázdné = dnes)</label><input id="n-dnes" type="date" data-kal="dnes" value="${S.nastaveni.kalendar.dnes}" ${zamek}></div></div>
      </div>
      <h2>Lhůty z předpisů</h2>
      <p class="uvod">Omluva do ${PREDPIS.lhutaOmluvyDny} kalendářních dnů (§ 67 odst. 1 školského zákona). Výzva ředitele po ${PREDPIS.dnuSouvisleNeomluvene} vyučovacích dnech bez omluvy, lhůta ${PREDPIS.lhutaVyzvyDny} dnů od doručení (§ 68 odst. 2). Tyto hodnoty se v aplikaci nemění.</p>
      ${jeVedeni() ? `<h2>Data školy</h2>
      <p class="uvod">Nahrajte soubory zaci.csv, ucitele.csv, tridy.csv, uvazky.csv, absence.csv, znamky.csv a případně opatreni.csv a podpora.csv. Nahráním nahradíte data celé školy pro všechny přihlášené.</p>
      <div class="akce">${S.nahravani ? '<input id="n-import" type="file" multiple accept=".csv" data-zmena="import" aria-label="Soubory CSV">' : '<span class="mensi">Ve veřejné ukázce je nahrávání vlastních dat vypnuté.</span>'}${S.rezim === 'ukazka' ? '<button class="tl tichy" data-akce="ukazka">Vrátit ukázku do výchozího stavu</button>' : ''}</div>` : ''}
      <h2>Formulace od AI</h2>
      <p class="uvod">${S.ai ? 'Služba AI je zapnutá. Jména žáků do ní neodcházejí a výsledek prochází kontrolou.' : 'Služba AI není na serveru nastavená. Agent píše návrhy ze šablon.'}</p>
      ${S.login ? `<h2>Heslo</h2>${formularHesla()}` : ''}`;
  },
};

function temataPlanu(uvazky) {
  const f = S.formular;
  if (f.planTemata !== undefined) return f.planTemata;
  const u = uvazky.find((x) => `${x.trida}|${x.predmet}` === f.planUvazek) ?? uvazky[0];
  return PRIKLAD_TEMAT[u.predmet] ?? '';
}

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
          <td><div class="mira"><b class="${e(p.stav)}" style="width:${Math.min(100, (p.procent / meritko) * 100)}%"></b><u style="left:${(lim / meritko) * 100}%"></u></div></td></tr>`).join('')}</tbody></table></div>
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
          <button class="tl tichy" data-akce="pozvat" data-zak="${e(z.kod)}">Pozvat k jednání</button>
        </div>
      </div>
    </div>`;
}

function detailUvazku(u) {
  const zaci = zaciTridy(u.trida);
  const smiPodklad = jeVedeni() || u.ucitel === kdo().kod;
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
    ${smiPodklad ? `<div class="akce" style="margin-top:14px"><button class="tl" data-akce="podklad" data-trida="${e(u.trida)}" data-predmet="${e(u.predmet)}">Připravit podklad ke klasifikační poradě</button></div>` : ''}`;
}

function tlacitkoPlanu(p) {
  const druh = p.druh === 'IVP' ? 'ivp' : 'plpp';
  const o = otevrenyNavrh(p.zak, druh);
  if (o) return `<button class="tl tichy" data-akce="otevri" data-id="${o.id}">Otevřít návrh ${o.id}</button>`;
  return `<button class="tl" data-akce="plan-podpory" data-zak="${e(p.zak)}" data-druh="${e(p.druh)}">Připravit návrh</button>`;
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
  const smiUzavrit = smi || n.autor === k.kod;
  const aiDuvod = n.bezAi ? 'U tohoto dokumentu se formulace od AI nenabízí.' : !S.ai ? 'Služba AI není nastavená, text je ze šablony.' : '';
  const komu = a ? a.komu.map((x) => `${e(x.jmeno)} (${x.role})`).join(', ') : 'dokument, neodesílá se zprávou';
  const upravitelny = n.stav === 'navrh';
  const text = upravitelny && S.rozepsano[n.id] !== undefined ? S.rozepsano[n.id] : n.text;
  const kontrola = S.kontroly[n.id];
  const zapisujeOpatreni = n.druh === 'opatreni' || n.druh === 'vyzva_68';
  return `
    <div class="akce" style="margin-bottom:14px"><button class="tl tichy" data-akce="zavri-navrh">Zpět na seznam</button><span class="stitek ${n.stav === 'navrh' ? 'pozor' : n.stav === 'zahozeno' ? '' : 'dobre'}">${STAVY[n.stav]}</span><span class="mensi">${n.id}, připravil(a) ${e(n.autorJmeno)}</span></div>
    <h1>${e(n.nazev)}</h1>
    <div class="dva" style="margin-top:18px">
      <div>
        <label for="text-navrhu">Text ${upravitelny ? '(můžete upravit)' : ''}</label>
        <textarea id="text-navrhu" class="text-navrhu" data-text="${n.id}" ${upravitelny ? '' : 'readonly'}>${e(text)}</textarea>
        <div class="akce" style="margin-top:12px">
          ${upravitelny ? `<button class="tl hlavni-akce" data-akce="schval" data-id="${n.id}" ${smi ? '' : 'disabled'}>Schválit</button>
            <button class="tl" data-akce="vylepsi" data-id="${n.id}" ${aiDuvod || S.pracuje ? 'disabled' : ''}>${S.pracuje ? 'AI píše…' : 'Vylepšit formulaci'}</button>
            ${smiUzavrit ? `<button class="tl tichy" data-akce="zahod" data-id="${n.id}">Zahodit</button>` : ''}` : ''}
          ${n.stav === 'schvaleno' ? `<button class="tl hlavni-akce" data-akce="kopiruj" data-id="${n.id}">Zkopírovat text</button>${V_RAMCI ? '' : '<button class="tl" data-akce="tisk">Vytisknout</button>'}${smiUzavrit ? `<button class="tl tichy" data-akce="odeslano" data-id="${n.id}">Označit jako odeslané</button>` : ''}` : ''}
        </div>
        ${upravitelny && !smi ? `<p class="mensi" style="margin-top:8px">${n.schvaluje === 'reditel' ? 'Tento návrh schvaluje ředitel školy. Už ho vidí ve svém seznamu Ke schválení.' : 'Tento návrh schvaluje třídní učitel nebo vedení. Už ho vidí ve svém seznamu Ke schválení.'}</p>` : ''}
        ${n.stav === 'schvaleno' && zapisujeOpatreni ? '<p class="mensi" style="margin-top:8px">Označením jako odeslané se opatření zapíše k žákovi a úkol zmizí všem.</p>' : ''}
        ${upravitelny && aiDuvod ? `<p class="mensi" style="margin-top:8px">${aiDuvod}</p>` : ''}
        ${kontrola && !kontrola.ok ? `<div class="poznamka zle">Formulace od AI neprošla kontrolou, zůstal původní text. ${kontrola.duvody.map(e).join(' ')}</div>` : ''}
      </div>
      <div class="karta">
        <dl class="udaje">
          <dt>Komu</dt><dd>${komu}</dd>
          <dt>Jak doručit</dt><dd>${e(n.kanal)}</dd>
          <dt>Schvaluje</dt><dd>${KDO_SCHVALUJE[n.schvaluje]}</dd>
          <dt>Opírá se o</dt><dd>${e(n.zdroj)}</dd>
          <dt>Text</dt><dd>${n.zdrojTextu === 'ai' ? 'formulace od AI, prošla kontrolou' : 'ze šablony'}</dd>
          ${n.schvalil ? `<dt>Schválil(a)</dt><dd>${e(n.schvalil)}, ${casCesky(n.schvaleno)}</dd>` : ''}
        </dl>
        ${a?.kopieNaVyber.length && upravitelny ? `<label style="margin-top:14px;color:var(--ink)"><input id="kopie-navrhu" type="checkbox" data-kopie="${n.id}" ${n.kopie ? 'checked' : ''}> Poslat kopii: ${a.kopieNaVyber.map((x) => `${e(x.jmeno)} (${x.role})`).join(', ')}</label>` : ''}
        ${n.kopie && !upravitelny && a?.kopieNaVyber.length ? `<p class="mensi" style="margin-top:10px">Kopie: ${a.kopieNaVyber.map((x) => e(x.jmeno)).join(', ')}</p>` : ''}
        ${(a?.poznamky ?? []).map((p) => `<div class="poznamka">${e(p)}</div>`).join('')}
      </div>
    </div>`;
}

// ---------- akce ----------

// Uloží rozepsaný text návrhu, pokud se liší od uloženého.
function ulozRozepsane(id) {
  return zapis(async () => {
    const n = navrhPodle(id);
    const text = S.rozepsano[id];
    if (text === undefined) return;
    if (!n || n.stav !== 'navrh') {
      // Návrh mezitím někdo schválil nebo zahodil; rozepsaný text už není kam uložit.
      delete S.rozepsano[id];
      delete S.zaklad[id];
      return;
    }
    if (text === n.text) {
      delete S.rozepsano[id];
      delete S.zaklad[id];
      return;
    }
    try {
      const { navrh } = await api('PATCH', `/api/navrhy/${id}`, { text, verze: S.zaklad[id] ?? n.verze });
      Object.assign(n, navrh);
      if (S.rozepsano[id] === text) {
        delete S.rozepsano[id];
        delete S.zaklad[id];
      } else {
        S.zaklad[id] = navrh.verze;
      }
    } catch (chyba) {
      // Někdo návrh mezitím změnil: vlastní rozepsaná verze ustoupí aktuální.
      if (chyba.stav === 409 || chyba.stav === 400) {
        delete S.rozepsano[id];
        delete S.zaklad[id];
      }
      await nactiFrontu();
      throw chyba;
    }
  });
}

async function sNavrhem(id, krok) {
  await ulozRozepsane(id);
  try {
    return await zapis(() => api('POST', `/api/navrhy/${id}/${krok}`, { verze: navrhPodle(id)?.verze }));
  } finally {
    await nactiFrontu();
  }
}

async function zaloz(pozadavek) {
  try {
    const { navrh } = await zapis(() => api('POST', '/api/navrhy', pozadavek));
    await nactiFrontu();
    S.navrh = navrh.id;
    S.pohled = 'fronta';
    return navrh;
  } catch (chyba) {
    // Návrh mezitím založil kolega: načteme frontu, ať je vidět.
    if (chyba.stav === 409) await nactiFrontu();
    throw chyba;
  }
}

function spoctiPlan() {
  const f = S.formular;
  const moje = S.data.uvazky.filter((u) => jeVedeni() || u.ucitel === kdo().kod);
  const uvazek = moje.find((u) => `${u.trida}|${u.predmet}` === f.planUvazek) ?? moje[0];
  const od = f.planOd ?? '2027-02-01';
  const doKdy = f.planDo ?? '2027-06-30';
  if (od > doKdy) throw new Error('Začátek období je až po jeho konci.');
  const temata = document.getElementById('p-temata')?.value ?? temataPlanu(moje);
  const rozvrh = rozvrhniTemata(ctiTemata(temata), uvazek.hodinTydne, od, doKdy, S.nastaveni.kalendar);
  return { udaje: { predmet: uvazek.predmet, trida: uvazek.trida, od, do: doKdy, temata }, rozvrh };
}

const AKCE = {
  'zaloz-skolu': async (d) => {
    const { kod } = await api('POST', '/api/piskoviste');
    location.href = d.kam === 'predvedeni' ? `/predvedeni.html?skola=${encodeURIComponent(kod)}` : `/?skola=${encodeURIComponent(kod)}`;
  },
  'kopiruj-odkaz': async () => {
    try {
      await navigator.clipboard.writeText(odkazSkoly());
      hlas('Odkaz je ve schránce.');
    } catch {
      hlas('Odkaz se nepodařilo zkopírovat; označte ho a zkopírujte ručně.', true);
    }
  },
  'prihlas-osobu': async (d) => {
    await prihlasOsobu(d.osoba);
    await start();
  },
  odhlas: async () => {
    await api('POST', '/api/odhlaseni');
    ulozKlic('');
    Object.assign(S, { navrh: null, rozbaleny: null, uvazek: null, trida: null, formular: {}, rozepsano: {}, zaklad: {}, planNahled: null });
    await naPrihlaseni();
  },
  pohled: (d) => { S.pohled = d.pohled; S.navrh = null; },
  trida: (d) => { S.trida = d.trida; S.rozbaleny = null; },
  rozbal: (d) => { S.rozbaleny = S.rozbaleny === d.zak ? null : d.zak; },
  uvazek: (d) => { S.uvazek = `${d.trida}|${d.predmet}`; S.pohled = 'hodnoceni'; },
  navrh: (d) => zaloz({ druh: d.druh, zak: d.zak }),
  otevri: (d) => { S.navrh = d.id; S.pohled = 'fronta'; },
  'zavri-navrh': () => { S.navrh = null; },
  pozvat: (d) => { S.formular = { zak: d.zak }; S.druhFormulare = 'pozvanka'; S.pohled = 'zpravy'; },
  'druh-formulare': (d) => { S.druhFormulare = d.druh; },
  'vytvor-formular': async (d) => {
    const f = S.formular;
    if (d.druh !== 'zapis_porady' && !f.zak) throw new Error('Vyberte žáka, kterého se návrh týká.');
    await zaloz({ druh: d.druh, zak: f.zak, udaje: { duvod: f.duvod, termin: f.termin, misto: f.misto, datum: f.datum, pritomni: f.pritomni, prubeh: f.prubeh, zavery: f.zavery, nazev: f.nazev, body: f.body, usneseni: f.usneseni, ukoly: f.ukoly ?? [] } });
    S.formular = {};
  },
  podklad: (d) => zaloz({ druh: 'podklad_klasifikace', trida: d.trida, predmet: d.predmet }),
  'plan-podpory': (d) => zaloz({ druh: 'plan_podpory', zak: d.zak, druhPlanu: d.druh, udaje: { skolniRok: '2026/2027' } }),
  'plan-nahled': () => { S.planNahled = spoctiPlan(); },
  'plan-uloz': async () => {
    const n = S.planNahled ?? spoctiPlan();
    await zaloz({ druh: 'tematicky_plan', trida: n.udaje.trida, predmet: n.udaje.predmet, udaje: { od: n.udaje.od, do: n.udaje.do, temata: n.udaje.temata } });
    S.planNahled = null;
  },
  schval: async (d) => { await sNavrhem(d.id, 'schval'); hlas('Schváleno. Text teď můžete zkopírovat nebo vytisknout.'); },
  zahod: async (d) => { await sNavrhem(d.id, 'zahod'); S.navrh = null; },
  odeslano: async (d) => { await sNavrhem(d.id, 'odeslano'); hlas('Označeno jako odeslané.'); },
  kopiruj: async (d) => {
    try {
      await navigator.clipboard.writeText(navrhPodle(d.id).text);
      hlas('Text je ve schránce.');
    } catch {
      document.getElementById('text-navrhu')?.select();
      hlas('Text je označený, zkopírujte ho klávesami Ctrl+C.');
    }
  },
  tisk: () => window.print(),
  vylepsi: async (d) => {
    await ulozRozepsane(d.id);
    S.pracuje = true;
    vykresli();
    try {
      const { kontrola } = await zapis(() => api('POST', `/api/navrhy/${d.id}/vylepsi`, { verze: navrhPodle(d.id)?.verze }));
      S.kontroly[d.id] = kontrola;
      await nactiFrontu();
      hlas(kontrola.ok ? 'Formulace je upravená. Přečtěte ji, než ji schválíte.' : 'Formulace od AI neprošla kontrolou. Zůstává původní text.', !kontrola.ok);
    } finally {
      S.pracuje = false;
    }
  },
  ukazka: async () => {
    await api('POST', '/api/ukazka/obnov');
    S.navrh = null;
    S.rozepsano = {};
    hlas('Ukázka je ve výchozím stavu.');
  },
};

koren.addEventListener('click', async (udalost) => {
  const cil = udalost.target.closest('[data-akce]');
  if (!cil || cil.disabled) return undefined;
  try {
    await AKCE[cil.dataset.akce]?.(cil.dataset);
  } catch (chyba) {
    if (odhlasen(chyba)) return naPrihlaseni();
    hlas(chyba.message, true);
  }
  return vykresli();
});

koren.addEventListener('keydown', (udalost) => {
  if ((udalost.key === 'Enter' || udalost.key === ' ') && udalost.target.matches('tr[data-akce]')) {
    udalost.preventDefault();
    udalost.target.click();
  }
});

koren.addEventListener('submit', async (udalost) => {
  udalost.preventDefault();
  const pole = Object.fromEntries(new FormData(udalost.target));
  try {
    if (udalost.target.dataset.formular === 'prihlaseni') {
      await api('POST', '/api/prihlaseni', { login: pole.login, heslo: pole.heslo });
      await start();
    } else {
      await api('POST', '/api/heslo', { stare: pole.stare, nove: pole.nove });
      hlas('Heslo je změněné.');
      if (S.obrazovka === 'heslo') await start();
    }
  } catch (chyba) {
    hlas(chyba.message, true);
  }
  vykresli();
});

// Psaní do polí jen ukládá hodnotu; obrazovka se nepřekresluje.
koren.addEventListener('input', (udalost) => {
  const d = udalost.target.dataset;
  if (d.pole) S.formular[d.pole] = udalost.target.value;
  if (d.ukol) {
    S.formular.ukoly ??= [{}, {}, {}];
    S.formular.ukoly[Number(d.ukol)][d.cast] = udalost.target.value;
  }
  if (d.text) {
    if (S.rozepsano[d.text] === undefined) S.zaklad[d.text] = navrhPodle(d.text)?.verze;
    S.rozepsano[d.text] = udalost.target.value;
  }
});

// Rozepsaný text návrhu se ukládá, když uživatel pole opustí. Po překreslení
// (třeba kvůli změně od kolegy) prohlížeč „změnu“ pole nehlásí, proto se
// neposlouchá ona, ale opuštění pole.
koren.addEventListener('focusout', async (udalost) => {
  const id = udalost.target.dataset?.text;
  if (prekresluji || !id || S.rozepsano[id] === undefined) return undefined;
  try {
    await ulozRozepsane(id);
  } catch (chyba) {
    if (odhlasen(chyba)) return naPrihlaseni();
    hlas(chyba.message, true);
    vykresli();
  }
  return undefined;
});

koren.addEventListener('change', async (udalost) => {
  if (prekresluji) return undefined;
  const cil = udalost.target;
  const d = cil.dataset;
  let prekreslit = cil.tagName === 'SELECT' || cil.type === 'file' || cil.type === 'checkbox';
  try {
    if (d.kopie) {
      await zapis(() => api('PATCH', `/api/navrhy/${d.kopie}`, { kopie: cil.checked, verze: navrhPodle(d.kopie)?.verze }));
      await nactiFrontu();
    } else if (d.nast) {
      await api('PUT', '/api/nastaveni', { skolniRad: { [d.nast]: cil.type === 'number' ? Number(cil.value) : cil.value } });
    } else if (d.stupen) {
      const stupne = S.nastaveni.skolniRad.stupneOpatreni.map((s, i) => ({ druh: s.druh, odHodin: i === Number(d.stupen) ? Number(cil.value) : s.odHodin }));
      await api('PUT', '/api/nastaveni', { skolniRad: { stupneOpatreni: stupne } });
    } else if (d.kal) {
      await api('PUT', '/api/nastaveni', { kalendar: { [d.kal]: cil.value } });
    } else if (d.zmena === 'import') {
      const soubory = {};
      for (const s of cil.files) soubory[s.name.replace(/\.csv$/i, '').toLowerCase()] = await s.text();
      const souhrn = await api('POST', '/api/data', { soubory });
      hlas(`Nahráno: ${souhrn.zaku} žáků, ${souhrn.absenci} záznamů absence, ${souhrn.znamek} známek.`);
    } else if (d.pole === 'planUvazek') {
      // Jiný předmět: zahodit náhled i rozepsaná témata, nabídne se příklad pro nový předmět.
      S.planNahled = null;
      delete S.formular.planTemata;
    } else if (d.pole === 'zak') {
      S.planNahled = null;
    } else {
      return undefined;
    }
  } catch (chyba) {
    if (odhlasen(chyba)) return naPrihlaseni();
    hlas(chyba.message, true);
    // Neplatná hodnota nastavení: vrátit do pole tu, která platí.
    prekreslit = true;
  }
  if (prekreslit) vykresli();
  return undefined;
});

start();
