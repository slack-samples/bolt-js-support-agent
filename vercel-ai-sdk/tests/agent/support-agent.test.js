import assert from 'node:assert';
import { afterEach, describe, it } from 'node:test';
import { MockLanguageModelV4 } from 'ai/test';

import { CaseyDeps } from '../../agent/deps.js';
import { runCasey } from '../../agent/support-agent.js';

describe('runCasey', () => {
  afterEach(() => {
    delete globalThis.AI_SDK_DEFAULT_PROVIDER;
  });

  it('returns the history with the response messages appended', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: {
        content: [{ type: 'text', text: 'Classic Monday. Let us reset that password.' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 8, text: 8, reasoning: undefined },
        },
        warnings: [],
      },
    });
    globalThis.AI_SDK_DEFAULT_PROVIDER = { languageModel: () => model };
    const history = [
      { role: 'user', content: 'My VPN is down' },
      { role: 'assistant', content: [{ type: 'text', text: 'Try reconnecting first.' }] },
      { role: 'user', content: 'Now my password is locked' },
    ];
    const deps = new CaseyDeps({}, 'U1', 'C1', '1.0', '2.0');

    const result = await runCasey(history, deps);

    assert.strictEqual(result.text, 'Classic Monday. Let us reset that password.');
    assert.deepStrictEqual(result.messages.slice(0, history.length), history);
    assert.deepStrictEqual(
      result.messages.slice(history.length).map((message) => message.role),
      ['assistant'],
    );
    assert.strictEqual(model.doGenerateCalls[0].prompt.filter((message) => message.role === 'user').length, 2);
  });
});
