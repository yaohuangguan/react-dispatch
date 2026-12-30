import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Dispatcher, EventMap, GlobalDispatcher } from '../src/index';

interface DispatchModule {
  createDispatcher: <Events extends EventMap>() => Dispatcher<Events>;
  dispatcher: GlobalDispatcher;
}

function runScenarioSuite(mod: DispatchModule) {
  const results: Record<string, unknown> = {};
  const d = mod.createDispatcher<{
    self: number;
    other: number;
    add: string;
    nested: number;
    dup: string;
    boom: string;
    clear: number;
  }>();

  // 1. Self unsubscribe during dispatch
  const selfOrder: string[] = [];
  let unsubSelf: (() => void) | undefined;
  unsubSelf = d.on('self', () => {
    selfOrder.push('a');
    unsubSelf?.();
  });
  d.on('self', () => {
    selfOrder.push('b');
  });
  d.dispatch('self', 1);
  d.dispatch('self', 2);
  results.self = { selfOrder, count: d.listenerCount('self') };

  // 2. One listener removing another during dispatch
  const otherOrder: string[] = [];
  const otherSecond = () => {
    otherOrder.push('second');
  };
  d.on('other', () => {
    otherOrder.push('first');
    d.off('other', otherSecond);
  });
  d.on('other', otherSecond);
  d.dispatch('other', 1);
  d.dispatch('other', 2);
  results.other = { otherOrder, count: d.listenerCount('other') };

  // 3. Adding listeners during dispatch
  const addOrder: string[] = [];
  d.once('add', (p) => {
    addOrder.push(`once:${p}`);
    d.on('add', (next) => addOrder.push(`lateOn:${next}`));
    d.once('add', (next) => addOrder.push(`lateOnce:${next}`));
  });
  d.dispatch('add', '1');
  d.dispatch('add', '2');
  results.add = { addOrder, count: d.listenerCount('add') };

  // 4. Nested dispatch & once under nested dispatch
  const nestedOrder: string[] = [];
  d.once('nested', (n) => {
    nestedOrder.push(`once:${n}`);
    if (n === 1) d.dispatch('nested', 2);
  });
  d.on('nested', (n) => {
    nestedOrder.push(`on:${n}`);
  });
  d.dispatch('nested', 1);
  results.nested = { nestedOrder, count: d.listenerCount('nested') };

  // 5. Duplicate callback registration & off() on mixed on+once
  const dupCalls: string[] = [];
  const dupFn = (p: string) => dupCalls.push(p);
  d.on('dup', dupFn);
  d.on('dup', dupFn);
  d.once('dup', dupFn);
  const beforeOffCount = d.listenerCount('dup');
  const offResult = d.off('dup', dupFn);
  const afterOffCount = d.listenerCount('dup');
  results.dup = { beforeOffCount, offResult, afterOffCount, dupCalls };

  // 6. Exception propagation
  const boomOrder: string[] = [];
  let errorMessage = '';
  d.once('boom', () => {
    throw new Error('parity boom');
  });
  d.on('boom', (p) => {
    boomOrder.push(p);
  });
  try {
    d.dispatch('boom', 'first');
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err);
  }
  d.dispatch('boom', 'second');
  results.boom = { errorMessage, boomOrder, count: d.listenerCount('boom') };

  // 7. clear() during dispatch
  const clearOrder: string[] = [];
  d.once('clear', (n) => {
    clearOrder.push(`once:${n}`);
    d.clear();
  });
  d.on('clear', (n) => {
    clearOrder.push(`on:${n}`);
  });
  d.dispatch('clear', 1);
  d.dispatch('clear', 2);
  results.clear = { clearOrder, count: d.listenerCount('clear') };

  // 8. Global dispatcher singleton reset
  mod.dispatcher.clear();
  const globalOrder: string[] = [];
  mod.dispatcher.on('g', (v) => globalOrder.push(String(v)));
  mod.dispatcher.dispatch('g', 'ok');
  mod.dispatcher.clear();
  results.global = { globalOrder, count: mod.dispatcher.listenerCount('g') };

  return results;
}

describe('ESM and CJS build parity (#43)', () => {
  let esmMod: DispatchModule;
  let cjsMod: DispatchModule;

  beforeAll(async () => {
    const [esmResult, cjsResult] = await Promise.all([
      build({
        entryPoints: ['src/index.ts'],
        bundle: true,
        platform: 'neutral',
        format: 'esm',
        target: 'es2020',
        write: false,
      }),
      build({
        entryPoints: ['src/index.ts'],
        bundle: true,
        platform: 'neutral',
        format: 'cjs',
        target: 'es2020',
        write: false,
      }),
    ]);

    const esmCode = esmResult.outputFiles[0].text;
    const cjsCode = cjsResult.outputFiles[0].text;

    esmMod = (await import(
      `data:text/javascript;charset=utf-8,${encodeURIComponent(esmCode)}`
    )) as DispatchModule;

    const cjsModule = { exports: {} as DispatchModule };
    const loadCjs = new Function('module', 'exports', cjsCode) as (
      module: { exports: DispatchModule },
      exports: DispatchModule,
    ) => void;
    loadCjs(cjsModule, cjsModule.exports);
    cjsMod = cjsModule.exports;
  });

  it('produces identical dispatch semantics across ESM and CJS builds', () => {
    const esmResults = runScenarioSuite(esmMod);
    const cjsResults = runScenarioSuite(cjsMod);

    expect(esmResults).toEqual(cjsResults);
    expect(esmResults).toEqual({
      self: { selfOrder: ['a', 'b', 'b'], count: 1 },
      other: { otherOrder: ['first', 'second', 'first'], count: 1 },
      add: { addOrder: ['once:1', 'lateOnce:2', 'lateOn:2'], count: 1 },
      nested: { nestedOrder: ['once:1', 'on:2', 'on:1'], count: 1 },
      dup: { beforeOffCount: 2, offResult: true, afterOffCount: 0, dupCalls: [] },
      boom: { errorMessage: 'parity boom', boomOrder: ['second'], count: 1 },
      clear: { clearOrder: ['once:1', 'on:1'], count: 0 },
      global: { globalOrder: ['ok'], count: 0 },
    });
  });
});
