import assert from 'node:assert';
import { describe, it } from 'node:test';

import { setTracingDisabled, Usage } from '@openai/agents';

import { CaseyDeps } from '../../agent/deps.js';
import { caseyAgent, runCasey } from '../../agent/support-agent.js';

setTracingDisabled(true);

describe('runCasey', () => {
  it('passes the stop button signal to the model', async (t) => {
    /** @type {import('@openai/agents').ModelRequest[]} */
    const requests = [];
    const original = caseyAgent.model;
    caseyAgent.model = {
      async getResponse(request) {
        requests.push(request);
        return {
          usage: new Usage(),
          output: [
            {
              type: 'message',
              id: 'msg_1',
              role: 'assistant',
              status: 'completed',
              content: [{ type: 'output_text', text: 'Done.' }],
            },
          ],
          responseId: undefined,
        };
      },
      getStreamedResponse() {
        throw new Error('Not implemented');
      },
    };
    t.after(() => {
      caseyAgent.model = original;
    });
    const controller = new AbortController();

    await runCasey('hi', new CaseyDeps(/** @type {any} */ ({}), 'U123', 'C123', '1.0', '1.0'), controller.signal);

    assert.strictEqual(requests[0].signal, controller.signal);
  });
});
