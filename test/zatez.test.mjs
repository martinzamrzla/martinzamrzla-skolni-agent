// Celá sborovna najednou: 50 učitelů, 2 zástupci a ředitelka pracují současně.

import test from 'node:test';
import assert from 'node:assert/strict';
import { zkouska } from '../tools/zatez.mjs';

test('53 lidí současně: nic se neztratí, nic se neschválí dvakrát, změny dorazí hned', { timeout: 60_000 }, async () => {
  const z = await zkouska();
  assert.deepEqual(z.chyby, []);
  assert.equal(z.skola.zaku, 560);
  assert.equal(z.prihlaseno, 53);
  // Všech 50 návrhů vzniklo a ředitelka o každém dostala událost.
  assert.equal(z.zalozeno, 50);
  assert.equal(z.udalostiUReditelky, 50);
  assert.equal(z.frontaReditelky, 50);
  assert.ok(z.posledniUdalostMs < 2000, `poslední událost za ${z.posledniUdalostMs} ms`);
  // 150 úprav prošlo, každý návrh je schválen právě jednou a je to v záznamu.
  assert.equal(z.uprav, 150);
  assert.equal(z.schvaleno, 50);
  assert.equal(z.dvojiSchvaleni, 0);
  assert.equal(z.schvaleniVZaznamu, 50);
  assert.equal(z.autoruSOznamenim, 50);
  assert.ok(z.zalozeniP95Ms < 2000 && z.upravyP95Ms < 2000);
});
