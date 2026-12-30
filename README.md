# react-dispatch

A tiny, dependency-free, type-safe event dispatcher for React and JavaScript applications.

[![npm version](https://img.shields.io/npm/v/react-dispatch.svg)](https://www.npmjs.com/package/react-dispatch)
[![license](https://img.shields.io/npm/l/react-dispatch.svg)](https://github.com/yaohuangguan/react-dispatch/blob/master/LICENSE)

## Highlights

- Zero runtime dependencies
- ESM and CommonJS builds
- Built and tested with the 2026 toolchain: TypeScript 7, Vitest 5, esbuild
- Legacy generic API remains supported
- Strongly typed event maps via `createDispatcher`
- `on()` / `once()` return unsubscribe functions
- Remove one callback or all listeners for an event
- `listenerCount()` and `clear()` utilities
- React is optional; the package works in vanilla JavaScript and Node.js too

## Install

```bash
npm install react-dispatch
```

## Quick start

```ts
import { dispatcher } from 'react-dispatch';

const unsubscribe = dispatcher.on<number>('counter:update', (value) => {
  console.log(value);
});

dispatcher.dispatch<number>('counter:update', 1);
unsubscribe();
```

## Typed event maps

```ts
import { createDispatcher } from 'react-dispatch';

type AppEvents = {
  'user:login': { userId: string; name: string };
  'cart:count': number;
};

const appEvents = createDispatcher<AppEvents>();

appEvents.on('user:login', (user) => {
  console.log(user.name);
});

appEvents.dispatch('user:login', {
  userId: 'usr_123',
  name: 'Sam',
});
```

Invalid event names and payload shapes are rejected by TypeScript.

## React example

```tsx
import { useEffect, useState } from 'react';
import { dispatcher } from 'react-dispatch';

export function Counter() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    return dispatcher.on<number>('counter:update', (value) => {
      setCount((current) => current + value);
    });
  }, []);

  return <div>{count}</div>;
}
```

## API

### `dispatcher.on<T>(event, callback)`

Registers a persistent listener and returns an unsubscribe function.

### `dispatcher.once<T>(event, callback)`

Registers a one-time listener and returns an unsubscribe function.

### `dispatcher.off(event, callback?)`

Removes a specific callback when provided. Without a callback, removes all listeners for the event. Arrays of event names are supported.

### `dispatcher.dispatch<T>(event, data?)`

Dispatches an event to all current listeners.

### `dispatcher.listenerCount(event)`

Returns the number of persistent and one-time listeners for an event.

### `dispatcher.clear()`

Removes every listener.

### `createDispatcher<EventMap>()`

Creates an isolated dispatcher with compile-time event-name and payload validation.

## Dispatch semantics

In 2.x, `dispatch()` follows deterministic snapshot semantics:

- **Entry snapshot and order**: On `dispatch(event, data)`, the dispatcher captures a snapshot of current `once` listeners and `on` listeners at dispatch entry, clears the `once` listeners for `event`, and invokes `once` listeners followed by `on` listeners in registration order.
- **Self-unsubscribing during dispatch**: Calling the returned `unsubscribe()` function (or `off()`) from inside a listener removes it from future dispatches while remaining listeners in the active snapshot continue running. Unsubscribe functions are idempotent and will not remove newer registrations created after `once` consumption, `off(event)`, or `clear()`.
- **Removing another listener during dispatch**: Removing another listener via `off()` or its `unsubscribe()` function updates the live registry immediately (reflected by `listenerCount()` and future dispatches), while the active dispatch still finishes its entry snapshot.
- **Adding listeners during dispatch**: Listeners registered via `on()` or `once()` during an active dispatch do not run in that active dispatch; they apply to subsequent dispatches (including nested dispatches triggered after registration).
- **Nested / reentrant dispatch**: Calling `dispatch()` from inside a listener executes synchronously with a fresh snapshot of current listeners before resuming the outer dispatch's remaining snapshot.
- **`once()` under nested dispatch**: Because `once` listeners for `event` are cleared before they are invoked, a nested `dispatch(event, ...)` does not re-fire already-consumed `once` listeners. Newly registered `once` listeners added before the nested `dispatch()` will fire in that nested dispatch.
- **Duplicate callback registration**: `on()` and `once()` store listeners in separate `Set`s per event. Registering the same callback reference multiple times with `on()` (or with `once()`) deduplicates it so it fires once per dispatch. Registering the same callback with both `on()` and `once()` stores it in both sets (`listenerCount()` counts both; the next dispatch invokes it once as `once` and once as `on`, and `off(event, callback)` removes it from both).
- **Handler exceptions**: Exceptions thrown by a listener propagate synchronously out of `dispatch()` and abort remaining listeners in that active dispatch. Consumed `once` listeners remain cleared; persistent `on` listeners remain registered. (Swallowing or aggregating handler errors would be a breaking change and is deferred to a future major version.)
- **`clear()` and `off()` during dispatch**: Both clear live registrations immediately (`listenerCount()` drops and subsequent/nested dispatches see the removal), while the active dispatch finishes iterating its entry snapshot unless a handler throws.

## Package output

- ESM: `dist/index.js`
- CommonJS: `dist/index.cjs`
- Types: `dist/index.d.ts`
- Source maps included
- `sideEffects: false` for tree-shaking

## Compatibility

- Node.js 18+
- Modern browsers
- React 18 / 19+ (React is not a dependency)
- TypeScript consumers supported; built and validated with TypeScript 7

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
npm run pack:check
```

## License

ISC
