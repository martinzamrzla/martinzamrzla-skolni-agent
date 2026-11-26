// Náhrada služby AI pro vývoj a testy: node tools/zkusebni-ai.mjs [port]
// Místo jazykového modelu vrací text s drobnou úpravou.
//   /ai            přeformuluje úvod, fakta nechá
//   /ai?vada=cislo přidá číslo, které v podkladech není (kontrola ho musí odmítnout)

import { createServer } from 'node:http';

export function spustZkusebniAi(port = 0) {
  const prijato = [];
  const server = createServer(async (pozadavek, odpoved) => {
    const url = new URL(pozadavek.url, 'http://localhost');
    let telo = '';
    for await (const kus of pozadavek) telo += kus;
    const vstup = JSON.parse(telo || '{}');
    prijato.push({ ...vstup, origin: pozadavek.headers.origin ?? '' });
    let text = String(vstup.text ?? '').replace('Dobrý den,', 'Vážení,');
    if (url.searchParams.get('vada') === 'cislo') text += '\n\nOzvěte se do 48 hodin.';
    odpoved.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    odpoved.end(JSON.stringify({ text }));
  });
  return new Promise((hotovo) => server.listen(port, () => hotovo({ adresa: `http://localhost:${server.address().port}/ai`, prijato, zavri: () => new Promise((z) => server.close(z)) })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const beh = await spustZkusebniAi(Number(process.argv[2] ?? 8124));
  console.log(`Zkušební AI běží na ${beh.adresa}`);
}
