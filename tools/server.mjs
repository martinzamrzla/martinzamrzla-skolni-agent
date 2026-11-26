// Místní server pro vývoj: node tools/server.mjs [port] [--zkusebni-ai]
// Podává složku web/. S přepínačem --zkusebni-ai přidá adresu /ai, která místo
// jazykového modelu vrací text s drobnou úpravou. Slouží jen ke zkoušení
// tlačítka „Vylepšit formulaci“ a kontroly odpovědi bez AWS.
//   /ai            přeformuluje úvod, fakta nechá
//   /ai?vada=cislo přidá číslo, které v podkladech není (kontrola to musí odmítnout)

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const port = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 8080);
const zkusebniAi = process.argv.includes('--zkusebni-ai');
const TYPY = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.csv': 'text/csv; charset=utf-8' };

createServer(async (pozadavek, odpoved) => {
  const url = new URL(pozadavek.url, 'http://localhost');
  if (zkusebniAi && url.pathname === '/ai' && pozadavek.method === 'POST') {
    let telo = '';
    for await (const kus of pozadavek) telo += kus;
    const { text } = JSON.parse(telo);
    let novy = text.replace('Dobrý den,', 'Vážení,');
    if (url.searchParams.get('vada') === 'cislo') novy += '\n\nOzvěte se do 48 hodin.';
    odpoved.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    odpoved.end(JSON.stringify({ text: novy }));
    return;
  }
  const cesta = normalize(join(WEB, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!cesta.startsWith(WEB)) {
    odpoved.writeHead(403).end();
    return;
  }
  try {
    const obsah = await readFile(cesta);
    odpoved.writeHead(200, { 'content-type': TYPY[extname(cesta)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    odpoved.end(obsah);
  } catch {
    odpoved.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Nenalezeno');
  }
}).listen(port, () => console.log(`Školní agent běží na http://localhost:${port}${zkusebniAi ? ' (se zkušební AI na /ai)' : ''}`));
