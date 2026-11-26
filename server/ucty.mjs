// Účty a přihlášení. Hesla se ukládají jen jako otisk (scrypt se solí),
// relace jako otisk náhodného klíče. V ukázkovém režimu se hesla nepoužívají.

import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
export const MIN_DELKA_HESLA = 10;
const MAX_POKUSU = 5;
const ZAMEK_MS = 15 * 60 * 1000;
const RELACE_MS = 12 * 60 * 60 * 1000;

const otisk = (klic) => createHash('sha256').update(klic).digest('hex');
const spocitej = async (heslo, sul) => (await scryptAsync(heslo.normalize('NFKC'), Buffer.from(sul, 'hex'), 64)).toString('hex');

export class ChybaPrihlaseni extends Error {}

export class Ucty {
  constructor(uloziste) {
    this.db = uloziste.db;
  }

  async nastavHeslo(login, osoba, heslo, musiZmenit = true) {
    if (typeof heslo !== 'string' || heslo.length < MIN_DELKA_HESLA) throw new ChybaPrihlaseni(`Heslo musí mít aspoň ${MIN_DELKA_HESLA} znaků.`);
    const sul = randomBytes(16).toString('hex');
    const hash = await spocitej(heslo, sul);
    this.db
      .prepare(`INSERT INTO ucty (login, osoba, hash, sul, musi_zmenit, pokusy, zamceno_do) VALUES (?, ?, ?, ?, ?, 0, 0)
        ON CONFLICT(login) DO UPDATE SET osoba = excluded.osoba, hash = excluded.hash, sul = excluded.sul, musi_zmenit = excluded.musi_zmenit, pokusy = 0, zamceno_do = 0`)
      .run(login, osoba, hash, sul, musiZmenit ? 1 : 0);
  }

  seznam() {
    return this.db.prepare('SELECT login, osoba, musi_zmenit FROM ucty ORDER BY login').all().map((r) => ({ ...r }));
  }

  // Vrací { login, osoba, musiZmenit }. Chybová zpráva neprozradí, zda účet existuje.
  async prihlas(login, heslo, ted = Date.now()) {
    const spatne = new ChybaPrihlaseni('Přihlašovací jméno nebo heslo nesouhlasí.');
    if (typeof login !== 'string' || typeof heslo !== 'string' || heslo.length > 200) throw spatne;
    const ucet = this.db.prepare('SELECT * FROM ucty WHERE login = ?').get(login.trim().toLowerCase());
    if (!ucet) {
      // Stejná práce jako u existujícího účtu, aby odezva neprozradila rozdíl.
      await spocitej(heslo, '00000000000000000000000000000000');
      throw spatne;
    }
    if (ucet.zamceno_do > ted) {
      throw new ChybaPrihlaseni(`Účet je po opakovaných pokusech zamčený. Zkuste to za ${Math.ceil((ucet.zamceno_do - ted) / 60000)} min.`);
    }
    const hash = await spocitej(heslo, ucet.sul);
    if (!timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(ucet.hash, 'hex'))) {
      const pokusy = ucet.pokusy + 1;
      this.db.prepare('UPDATE ucty SET pokusy = ?, zamceno_do = ? WHERE login = ?').run(pokusy >= MAX_POKUSU ? 0 : pokusy, pokusy >= MAX_POKUSU ? ted + ZAMEK_MS : 0, ucet.login);
      throw spatne;
    }
    this.db.prepare('UPDATE ucty SET pokusy = 0, zamceno_do = 0 WHERE login = ?').run(ucet.login);
    return { login: ucet.login, osoba: ucet.osoba, musiZmenit: ucet.musi_zmenit === 1 };
  }

  async zmenHeslo(login, stare, nove) {
    await this.prihlas(login, stare);
    if (nove === stare) throw new ChybaPrihlaseni('Nové heslo musí být jiné než dosavadní.');
    const ucet = this.db.prepare('SELECT osoba FROM ucty WHERE login = ?').get(login);
    await this.nastavHeslo(login, ucet.osoba, nove, false);
    // Ostatní relace téhož účtu končí.
    this.db.prepare('DELETE FROM relace WHERE login = ?').run(login);
  }

  zalozRelaci(osoba, login = null, ted = Date.now()) {
    const klic = randomBytes(32).toString('base64url');
    this.db.prepare('DELETE FROM relace WHERE vyprsi < ?').run(ted);
    this.db.prepare('INSERT INTO relace (otisk, login, osoba, vyprsi) VALUES (?, ?, ?, ?)').run(otisk(klic), login, osoba, ted + RELACE_MS);
    return klic;
  }

  overRelaci(klic, ted = Date.now()) {
    if (!klic) return null;
    const r = this.db.prepare('SELECT login, osoba, vyprsi FROM relace WHERE otisk = ?').get(otisk(klic));
    if (!r || r.vyprsi < ted) return null;
    const musiZmenit = r.login ? this.db.prepare('SELECT musi_zmenit FROM ucty WHERE login = ?').get(r.login)?.musi_zmenit === 1 : false;
    return { login: r.login, osoba: r.osoba, musiZmenit };
  }

  zrusRelaci(klic) {
    if (klic) this.db.prepare('DELETE FROM relace WHERE otisk = ?').run(otisk(klic));
  }
}
