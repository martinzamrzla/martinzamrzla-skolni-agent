// Trvalé uložení v SQLite (součást Node.js, žádná instalace). Jeden soubor
// na školu. Server je jediný, kdo do něj zapisuje.

import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS hodnoty (klic TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS soubory (nazev TEXT PRIMARY KEY, obsah TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS navrhy (id TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS zaznam (poradi INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS opatreni (zak TEXT NOT NULL, datum TEXT NOT NULL, druh TEXT NOT NULL, navrh TEXT);
CREATE TABLE IF NOT EXISTS ucty (
  login TEXT PRIMARY KEY, osoba TEXT NOT NULL, hash TEXT NOT NULL, sul TEXT NOT NULL,
  musi_zmenit INTEGER NOT NULL DEFAULT 1, pokusy INTEGER NOT NULL DEFAULT 0, zamceno_do INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS relace (otisk TEXT PRIMARY KEY, login TEXT, osoba TEXT NOT NULL, vyprsi INTEGER NOT NULL);
`;

export class Uloziste {
  constructor(cesta = ':memory:') {
    this.db = new DatabaseSync(cesta);
    this.db.exec(SCHEMA);
  }

  // Buď se uloží vše, nebo nic.
  transakce(prace) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const vysledek = prace();
      this.db.exec('COMMIT');
      return vysledek;
    } catch (chyba) {
      this.db.exec('ROLLBACK');
      throw chyba;
    }
  }

  hodnota(klic) {
    const r = this.db.prepare('SELECT json FROM hodnoty WHERE klic = ?').get(klic);
    return r ? JSON.parse(r.json) : null;
  }
  nastavHodnotu(klic, hodnota) {
    this.db.prepare('INSERT INTO hodnoty (klic, json) VALUES (?, ?) ON CONFLICT(klic) DO UPDATE SET json = excluded.json').run(klic, JSON.stringify(hodnota));
  }

  soubory() {
    return Object.fromEntries(this.db.prepare('SELECT nazev, obsah FROM soubory').all().map((r) => [r.nazev, r.obsah]));
  }
  nahradSoubory(soubory) {
    this.db.exec('DELETE FROM soubory');
    const vloz = this.db.prepare('INSERT INTO soubory (nazev, obsah) VALUES (?, ?)');
    for (const [nazev, obsah] of Object.entries(soubory)) vloz.run(nazev, obsah);
  }

  navrhy() {
    return this.db.prepare('SELECT json FROM navrhy ORDER BY id DESC').all().map((r) => JSON.parse(r.json));
  }
  ulozNavrh(navrh) {
    this.db.prepare('INSERT INTO navrhy (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json').run(navrh.id, JSON.stringify(navrh));
  }

  zaznam() {
    return this.db.prepare('SELECT json FROM zaznam ORDER BY poradi DESC').all().map((r) => JSON.parse(r.json));
  }
  pridejZaznam(radek) {
    this.db.prepare('INSERT INTO zaznam (json) VALUES (?)').run(JSON.stringify(radek));
  }

  opatreni() {
    return this.db.prepare('SELECT zak, datum, druh FROM opatreni').all().map((r) => ({ ...r }));
  }
  pridejOpatreni(o) {
    this.db.prepare('INSERT INTO opatreni (zak, datum, druh, navrh) VALUES (?, ?, ?, ?)').run(o.zak, o.datum, o.druh, o.navrh ?? null);
  }

  smazPraci() {
    this.db.exec('DELETE FROM navrhy; DELETE FROM zaznam; DELETE FROM opatreni;');
  }

  zavri() {
    this.db.close();
  }
}
