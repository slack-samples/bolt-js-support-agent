import assert from 'node:assert';
import { afterEach, describe, it, mock } from 'node:test';

import { sdk } from '../../../agent/casey.js';
import { handleAppMentioned } from '../../../listeners/events/app-mentioned.js';
import { runStore, sessionStore } from '../../../thread-context/index.js';

describe('handleAppMentioned', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('looks up a separate session for a second person who mentions the agent in a thread', async () => {
    sessionStore.setSession('C123', '1.0', 'U123', 'session-1');
    const lookup = mock.method(sessionStore, 'getSession', () => {
      throw new Error('stop before running the agent');
    });
    await handleAppMentioned({
      client: {
        agents: { sessions: { setStatus: mock.fn(async () => {}) } },
        reactions: { add: mock.fn(async () => {}) },
      },
      context: { botUserId: 'UBOT', userId: 'U456' },
      event: { channel: 'C123', text: '<@UBOT> what did you find?', thread_ts: '1.0', ts: '3.0', user: 'U456' },
      logger: { error: mock.fn() },
      say: mock.fn(async () => {}),
      sayStream: mock.fn(),
    });
    assert.deepStrictEqual(lookup.mock.calls[0].arguments, ['C123', '1.0', 'U456']);
    mock.restoreAll();
    assert.strictEqual(sessionStore.getSession('C123', '1.0', 'U123'), 'session-1');
  });

  it('warns and leaves processing when the agent fails', async () => {
    const client = {
      agents: {
        sessions: {
          setStatus: mock.fn(async ({ status }) => {
            if (status === 'processing') throw new Error('boom');
          }),
        },
      },
      reactions: { add: mock.fn(async () => {}) },
    };
    const say = mock.fn(async () => {});

    await handleAppMentioned({
      client,
      context: { botUserId: 'UBOT', userId: 'U123' },
      event: { channel: 'C123', text: '<@UBOT> hello', ts: '1.0', user: 'U123' },
      logger: { error: mock.fn() },
      say,
      sayStream: mock.fn(),
    });

    assert.strictEqual(say.mock.calls[0].arguments[0].text, ':warning: Something went wrong! (Error: boom)');
    assert.deepStrictEqual(
      client.agents.sessions.setStatus.mock.calls.map((call) => call.arguments[0]),
      [
        { channel_id: 'C123', thread_ts: '1.0', status: 'processing' },
        { channel_id: 'C123', thread_ts: '1.0', status: 'active' },
      ],
    );
  });

  it('skips the reply when a stop lands after the agent finishes', async (t) => {
    t.mock.method(sdk, 'query', async function* () {
      runStore.stopBefore('C123', '1.0', '2.0');
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } };
    });
    const sayStream = mock.fn();

    await handleAppMentioned({
      client: {
        agents: { sessions: { setStatus: mock.fn(async () => {}) } },
        reactions: { add: mock.fn(async () => {}) },
      },
      context: { botUserId: 'UBOT', userId: 'U123' },
      event: { channel: 'C123', text: '<@UBOT> hello', ts: '1.0', user: 'U123' },
      logger: { error: mock.fn() },
      say: mock.fn(async () => {}),
      sayStream,
    });

    assert.strictEqual(sayStream.mock.callCount(), 0);
  });
});
