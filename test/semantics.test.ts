import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDispatcher, dispatcher } from '../src/index';

describe('dispatch semantics (#43)', () => {
  beforeEach(() => dispatcher.clear());

  it('allows a listener to unsubscribe itself during dispatch without affecting remaining listeners', () => {
    const order: string[] = [];
    let unsubFirst: (() => void) | undefined;

    unsubFirst = dispatcher.on('self-unsub', () => {
      order.push('first');
      unsubFirst?.();
    });
    dispatcher.on('self-unsub', () => {
      order.push('second');
    });

    dispatcher.dispatch('self-unsub', undefined);
    expect(order).toEqual(['first', 'second']);
    expect(dispatcher.listenerCount('self-unsub')).toBe(1);

    order.length = 0;
    dispatcher.dispatch('self-unsub', undefined);
    expect(order).toEqual(['second']);
  });

  it('makes stale unsubscribe functions safe no-ops after once consumption, off, or clear', () => {
    const cb = vi.fn();
    const staleOnceUnsub = dispatcher.once('stale', () => {
      dispatcher.once('stale', cb);
    });
    dispatcher.dispatch('stale', 1);
    staleOnceUnsub();
    expect(dispatcher.listenerCount('stale')).toBe(1);
    dispatcher.dispatch('stale', 2);
    expect(cb).toHaveBeenCalledTimes(1);

    const persistentCb = vi.fn();
    const staleOnUnsub = dispatcher.on('stale-on', persistentCb);
    dispatcher.clear();
    dispatcher.on('stale-on', persistentCb);
    staleOnUnsub();
    expect(dispatcher.listenerCount('stale-on')).toBe(1);
    dispatcher.dispatch('stale-on', 3);
    expect(persistentCb).toHaveBeenCalledTimes(1);
  });

  it('completes the entry snapshot when one listener removes another during dispatch', () => {
    const order: string[] = [];
    const removeResults: boolean[] = [];
    const second = vi.fn(() => {
      order.push('second');
    });

    dispatcher.on('remove-other', () => {
      order.push('first');
      removeResults.push(dispatcher.off('remove-other', second));
      expect(dispatcher.listenerCount('remove-other')).toBe(1);
    });
    dispatcher.on('remove-other', second);

    dispatcher.dispatch('remove-other', 'first-run');
    expect(order).toEqual(['first', 'second']);
    expect(removeResults).toEqual([true]);
    expect(second).toHaveBeenCalledTimes(1);

    dispatcher.dispatch('remove-other', 'second-run');
    expect(removeResults).toEqual([true, false]);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('does not invoke on or once listeners added during an active dispatch until the next dispatch', () => {
    const order: string[] = [];
    const lateOn = vi.fn((payload: string) => {
      order.push(`lateOn:${payload}`);
    });
    const lateOnce = vi.fn((payload: string) => {
      order.push(`lateOnce:${payload}`);
    });

    dispatcher.once('add-during', (payload: string) => {
      order.push(`once:${payload}`);
      dispatcher.on('add-during', lateOn);
      dispatcher.once('add-during', lateOnce);
    });
    dispatcher.on('add-during', (payload: string) => {
      order.push(`on:${payload}`);
    });

    dispatcher.dispatch('add-during', 'first');
    expect(order).toEqual(['once:first', 'on:first']);
    expect(lateOn).not.toHaveBeenCalled();
    expect(lateOnce).not.toHaveBeenCalled();

    order.length = 0;
    dispatcher.dispatch('add-during', 'second');
    expect(order).toEqual(['lateOnce:second', 'on:second', 'lateOn:second']);
  });

  it('handles nested/reentrant dispatch of the same event synchronously with fresh snapshots', () => {
    const trace: string[] = [];

    dispatcher.on('nested', (depth: number) => {
      trace.push(`A:${depth}`);
      if (depth === 1) {
        dispatcher.dispatch('nested', 2);
      }
    });
    dispatcher.on('nested', (depth: number) => {
      trace.push(`B:${depth}`);
    });

    dispatcher.dispatch('nested', 1);
    expect(trace).toEqual(['A:1', 'A:2', 'B:2', 'B:1']);
  });

  it('does not re-fire consumed once() listeners during nested dispatch', () => {
    const onceCalls: number[] = [];
    const nestedOnceCalls: number[] = [];

    dispatcher.once('nested-once', (depth: number) => {
      onceCalls.push(depth);
      if (depth === 1) {
        dispatcher.once('nested-once', (innerDepth: number) => {
          nestedOnceCalls.push(innerDepth);
        });
        dispatcher.dispatch('nested-once', 2);
      }
    });

    dispatcher.dispatch('nested-once', 1);
    expect(onceCalls).toEqual([1]);
    expect(nestedOnceCalls).toEqual([2]);
    expect(dispatcher.listenerCount('nested-once')).toBe(0);
  });

  it('deduplicates identical callback registrations per store and removes from both on off()', () => {
    const shared = vi.fn();

    dispatcher.on('dup', shared);
    dispatcher.on('dup', shared);
    expect(dispatcher.listenerCount('dup')).toBe(1);

    dispatcher.once('dup', shared);
    dispatcher.once('dup', shared);
    expect(dispatcher.listenerCount('dup')).toBe(2);

    dispatcher.dispatch('dup', 'payload');
    expect(shared).toHaveBeenCalledTimes(2);
    expect(dispatcher.listenerCount('dup')).toBe(1);

    dispatcher.once('dup', shared);
    expect(dispatcher.listenerCount('dup')).toBe(2);
    expect(dispatcher.off('dup', shared)).toBe(true);
    expect(dispatcher.listenerCount('dup')).toBe(0);

    dispatcher.dispatch('dup', 'after-off');
    expect(shared).toHaveBeenCalledTimes(2);
  });

  it('removes both on and once listeners when off() is called without a callback or with an array', () => {
    const onCb = vi.fn();
    const onceCb = vi.fn();

    dispatcher.on('mixed-off', onCb);
    dispatcher.once('mixed-off', onceCb);
    expect(dispatcher.off('mixed-off')).toBe(true);
    expect(dispatcher.listenerCount('mixed-off')).toBe(0);
    dispatcher.dispatch('mixed-off', 1);
    expect(onCb).not.toHaveBeenCalled();
    expect(onceCb).not.toHaveBeenCalled();

    dispatcher.on('arr-a', onCb);
    dispatcher.once('arr-a', onceCb);
    dispatcher.once('arr-b', onceCb);
    expect(dispatcher.off(['arr-a', 'arr-b'])).toBe(true);
    expect(dispatcher.listenerCount('arr-a')).toBe(0);
    expect(dispatcher.listenerCount('arr-b')).toBe(0);

    dispatcher.on('arr-cb-1', onCb);
    dispatcher.once('arr-cb-1', onceCb);
    dispatcher.on('arr-cb-2', onCb);
    expect(dispatcher.off(['arr-cb-1', 'arr-cb-2'], onCb)).toBe(true);
    expect(dispatcher.listenerCount('arr-cb-1')).toBe(1);
    expect(dispatcher.listenerCount('arr-cb-2')).toBe(0);

    // @ts-expect-error runtime hardening: non-function callback should not wipe all listeners
    expect(dispatcher.off('arr-cb-1', null)).toBe(false);
    expect(dispatcher.listenerCount('arr-cb-1')).toBe(1);
  });

  it('propagates handler exceptions synchronously and stops remaining listeners in the active dispatch', () => {
    const afterThrow = vi.fn();
    const onceAfterThrow = vi.fn();

    dispatcher.once('boom', () => {
      throw new Error('handler failure');
    });
    dispatcher.once('boom', onceAfterThrow);
    dispatcher.on('boom', afterThrow);

    expect(() => dispatcher.dispatch('boom', 'x')).toThrow('handler failure');
    expect(onceAfterThrow).not.toHaveBeenCalled();
    expect(afterThrow).not.toHaveBeenCalled();
    expect(dispatcher.listenerCount('boom')).toBe(1);

    dispatcher.dispatch('boom', 'y');
    expect(onceAfterThrow).not.toHaveBeenCalled();
    expect(afterThrow).toHaveBeenCalledOnce();
    expect(afterThrow).toHaveBeenCalledWith('y');
  });

  it('updates live stores immediately on clear()/off() during dispatch while finishing the entry snapshot', () => {
    const order: string[] = [];

    dispatcher.once('clear-during', () => {
      order.push('once');
      dispatcher.clear();
      expect(dispatcher.listenerCount('clear-during')).toBe(0);
    });
    dispatcher.on('clear-during', () => {
      order.push('on');
    });

    dispatcher.dispatch('clear-during', undefined);
    expect(order).toEqual(['once', 'on']);
    expect(dispatcher.listenerCount('clear-during')).toBe(0);

    order.length = 0;
    dispatcher.dispatch('clear-during', undefined);
    expect(order).toEqual([]);

    const typed = createDispatcher<{ ping: number }>();
    typed.on('ping', (n) => {
      order.push(`ping1:${n}`);
      typed.off('ping');
      expect(typed.listenerCount('ping')).toBe(0);
    });
    typed.on('ping', (n) => {
      order.push(`ping2:${n}`);
    });

    typed.dispatch('ping', 7);
    expect(order).toEqual(['ping1:7', 'ping2:7']);
    typed.dispatch('ping', 8);
    expect(order).toEqual(['ping1:7', 'ping2:7']);
  });
});
