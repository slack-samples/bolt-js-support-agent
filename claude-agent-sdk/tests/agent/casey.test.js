import assert from 'node:assert';
import { describe, it } from 'node:test';

import { runCaseyAgent, sdk } from '../../agent/casey.js';

describe('runCaseyAgent', () => {
  it('passes the stop button abort controller to the run', async (t) => {
    const query = t.mock.method(sdk, 'query', async function* () {});
    const abortController = new AbortController();

    await runCaseyAgent('hi', undefined, undefined, abortController);

    assert.strictEqual(query.mock.calls[0].arguments[0].options.abortController, abortController);
  });
});
