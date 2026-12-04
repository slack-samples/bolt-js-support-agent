import assert from 'node:assert';
import { describe, it } from 'node:test';

import { RunStore } from '../../thread-context/runs.js';

describe('RunStore', () => {
  it("aborts a thread's runs from before the stop and leaves newer runs and other threads", () => {
    const store = new RunStore();
    const before = store.start('C123', '1.0', '2.0');
    const after = store.start('C123', '1.0', '4.0');
    const elsewhere = store.start('C123', '5.0', '2.0');

    store.stopBefore('C123', '1.0', '3.0');

    assert.strictEqual(before.signal.aborted, true);
    assert.strictEqual(after.signal.aborted, false);
    assert.strictEqual(elsewhere.signal.aborted, false);
  });
});
