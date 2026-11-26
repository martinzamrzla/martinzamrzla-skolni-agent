// Správa účtů pro ostrý režim (REZIM=skola). Spouští správce na serveru.
//
//   node tools/ucty.mjs nahraj <složka s CSV>   první nahrání dat školy (dál už v aplikaci)
//   node tools/ucty.mjs zaloz-vse               účet pro každého učitele z dat, první hesla do souboru
//   node tools/ucty.mjs reset <login>           nové první heslo pro jeden účet
//   node tools/ucty.mjs seznam                  kdo má účet
//
// Databáze se bere z proměnné DATA (výchozí data/skola.sqlite).
// První hesla se zapíší do souboru ucty-prvni-hesla.csv jen pro vlastníka;
// po rozdání ho smažte. Každý si heslo při prvním přihlášení musí změnit.

import { randomInt } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Uloziste } from '../server/uloziste.mjs';
import { Ucty } from '../server/ucty.mjs';
import { nactiData } from '../web/core/csv.js';

const ABECEDA = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const noveHeslo = () => Array.from({ length: 14 }, () => ABECEDA[randomInt(ABECEDA.length)]).join('');

// "Mgr. Jana Horáková, Ph.D." -> "horakova"
export function loginZeJmena(jmeno, obsazene) {
  const bezTitulu = jmeno.split(',')[0].split(/\s+/).filter((s) => !s.endsWith('.'));
  const zaklad = (bezTitulu[bezTitulu.length - 1] ?? 'ucet').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'ucet';
  let login = zaklad;
  for (let i = 2; obsazene.has(login); i += 1) login = `${zaklad}${i}`;
  obsazene.add(login);
  return login;
}

function zapisHesla(cesta, radky) {
  writeFileSync(cesta, `login;jmeno;prvni_heslo\n${radky.map((r) => `${r.login};${r.jmeno};${r.heslo}`).join('\n')}\n`, { mode: 0o600 });
}

async function hlavni([prikaz, argument]) {
  const cestaDb = process.env.DATA ?? 'data/skola.sqlite';
  mkdirSync(dirname(cestaDb), { recursive: true });
  const uloziste = new Uloziste(cestaDb);
  const ucty = new Ucty(uloziste);
  const soubor = process.env.HESLA ?? 'ucty-prvni-hesla.csv';
  try {
    if (prikaz === 'nahraj') {
      const soubory = Object.fromEntries(readdirSync(argument).filter((n) => n.endsWith('.csv')).map((n) => [n.replace(/\.csv$/, ''), readFileSync(join(argument, n), 'utf8')]));
      const data = nactiData(soubory);
      uloziste.nahradSoubory(soubory);
      console.log(`Nahráno: ${data.zaci.length} žáků, ${data.ucitele.length} učitelů, ${data.tridy.length} tříd.`);
    } else if (prikaz === 'zaloz-vse') {
      const soubory = uloziste.soubory();
      if (!soubory.ucitele) throw new Error('V databázi nejsou data školy. Nejdřív: node tools/ucty.mjs nahraj <složka>');
      const data = nactiData(soubory);
      const existujici = ucty.seznam();
      const obsazene = new Set(existujici.map((u) => u.login));
      const maUcet = new Set(existujici.map((u) => u.osoba));
      const nove = [];
      for (const u of data.ucitele.filter((x) => !maUcet.has(x.kod))) {
        const login = loginZeJmena(u.jmeno, obsazene);
        const heslo = noveHeslo();
        await ucty.nastavHeslo(login, u.kod, heslo, true);
        nove.push({ login, jmeno: u.jmeno, heslo });
      }
      if (nove.length) zapisHesla(soubor, nove);
      console.log(nove.length ? `Založeno účtů: ${nove.length}. První hesla jsou v souboru ${soubor}; po rozdání ho smažte.` : 'Všichni učitelé už účet mají.');
    } else if (prikaz === 'reset') {
      const ucet = ucty.seznam().find((u) => u.login === argument);
      if (!ucet) throw new Error(`Účet ${argument} neexistuje.`);
      const heslo = noveHeslo();
      await ucty.nastavHeslo(ucet.login, ucet.osoba, heslo, true);
      zapisHesla(soubor, [{ login: ucet.login, jmeno: '', heslo }]);
      console.log(`Nové první heslo pro ${ucet.login} je v souboru ${soubor}; po předání ho smažte.`);
    } else if (prikaz === 'seznam') {
      for (const u of ucty.seznam()) console.log(`${u.login}\t${u.osoba}\t${u.musi_zmenit ? 'čeká na první přihlášení' : 'aktivní'}`);
    } else {
      console.log('Použití: node tools/ucty.mjs nahraj <složka> | zaloz-vse | reset <login> | seznam');
      process.exitCode = 1;
    }
  } finally {
    uloziste.zavri();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  hlavni(process.argv.slice(2)).catch((chyba) => {
    console.error(chyba.message);
    process.exit(1);
  });
}
