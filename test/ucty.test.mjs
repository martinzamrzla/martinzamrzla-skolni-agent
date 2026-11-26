// Správa účtů z příkazové řádky a přihlášení s prvním heslem.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { spust } from '../server/server.mjs';
import { Klient } from '../tools/klient.mjs';
import { loginZeJmena } from '../tools/ucty.mjs';

test('přihlašovací jména: bez titulů a diakritiky, stejná příjmení se odliší', () => {
  const obsazene = new Set();
  assert.equal(loginZeJmena('Mgr. Jana Horáková', obsazene), 'horakova');
  assert.equal(loginZeJmena('PhDr. Petr Horák, Ph.D.', obsazene), 'horak');
  assert.equal(loginZeJmena('Ing. Eva Horáková', obsazene), 'horakova2');
  assert.equal(loginZeJmena('Mgr. Šárka Žďárská-Nová', obsazene), 'zdarskanova');
});

test('správce nahraje data, založí účty a učitelka se přihlásí prvním heslem', async () => {
  const slozka = mkdtempSync(join(tmpdir(), 'skolni-agent-ucty-'));
  const prostredi = { ...process.env, DATA: join(slozka, 'skola.sqlite'), HESLA: join(slozka, 'hesla.csv') };
  const spustPrikaz = (...argumenty) => execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'tools/ucty.mjs', ...argumenty], { env: prostredi, encoding: 'utf8' });
  let beh;
  try {
    assert.match(spustPrikaz('nahraj', 'data/ukazka'), /86 žáků, 8 učitelů/);
    const vystup = spustPrikaz('zaloz-vse');
    assert.match(vystup, /Založeno účtů: 8/);
    const hesla = readFileSync(prostredi.HESLA, 'utf8').trim().split('\n').slice(1).map((r) => r.split(';'));
    assert.equal(hesla.length, 8);
    // Hesla jsou jen v souboru pro vlastníka, ne na výstupu příkazu.
    assert.equal(statSync(prostredi.HESLA).mode & 0o077, 0);
    for (const [, , heslo] of hesla) assert.ok(heslo.length === 14 && !vystup.includes(heslo));
    assert.match(spustPrikaz('zaloz-vse'), /Všichni učitelé už účet mají/);
    assert.match(spustPrikaz('seznam'), /horakova\tU03\tčeká na první přihlášení/);

    beh = await spust({ rezim: 'skola', cestaDb: prostredi.DATA });
    const [login, , heslo] = hesla.find((r) => r[0] === 'horakova');
    const k = new Klient(beh.adresa);
    const r = await k.post('/api/prihlaseni', { login, heslo });
    assert.equal(r.stav, 200);
    assert.equal(r.telo.musiZmenit, true);
    assert.equal((await k.get('/api/ja')).telo.ja.jmeno, 'Mgr. Jana Horáková');
    // Ostrý režim počítá k dnešnímu dni, ne k datu ukázky.
    assert.equal((await k.get('/api/ja')).telo.nastaveni.kalendar.dnes, '');
  } finally {
    await beh?.zavri();
    rmSync(slozka, { recursive: true, force: true });
  }
});
