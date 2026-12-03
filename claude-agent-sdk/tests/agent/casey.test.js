import assert from 'node:assert';
import { describe, it } from 'node:test';

import { AbortError } from '@anthropic-ai/claude-agent-sdk';

import { runCaseyAgent } from '../../agent/casey.js';

describe('runCaseyAgent', () => {
  it('passes the stop button abort controller to the run', async () => {
    const abortController = new AbortController();
    abortController.abort();

    await assert.rejects(runCaseyAgent('hi', undefined, undefined, abortController), AbortError);
  });
});
