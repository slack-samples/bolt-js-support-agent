import assert from 'node:assert';
import { beforeEach, describe, it, mock } from 'node:test';

import { handleAgentSessionStopped } from '../../../listeners/events/agent-session-stopped.js';
import { handleAppMentioned } from '../../../listeners/events/app-mentioned.js';
import { runStore } from '../../../thread-context/index.js';

describe('handleAgentSessionStopped', () => {
  let client;

  beforeEach(() => {
    client = {
      agents: { sessions: { setStatus: mock.fn(async () => {}) } },
      chat: { postMessage: mock.fn(async () => {}) },
      reactions: { add: mock.fn(async () => {}) },
    };
  });

  async function stop() {
    await handleAgentSessionStopped({
      client,
      event: { channel: 'C123', thread_ts: '1.0', event_ts: '3.0', streaming_message_ts: [] },
    });
  }

  it('aborts the thread run, confirms the stop, and leaves processing', async () => {
    const run = runStore.start('C123', '1.0', '1.0');

    await stop();

    assert.strictEqual(run.signal.aborted, true);
    assert.deepStrictEqual(client.chat.postMessage.mock.calls[0].arguments[0], {
      channel: 'C123',
      thread_ts: '1.0',
      text: 'Stopped.',
    });
    assert.deepStrictEqual(client.agents.sessions.setStatus.mock.calls[0].arguments[0], {
      channel_id: 'C123',
      thread_ts: '1.0',
      status: 'active',
    });
  });

  it('a stopped run posts nothing more', async () => {
    const say = mock.fn(async () => {});
    client.agents.sessions.setStatus.mock.mockImplementationOnce(async () => {
      await stop();
      throw new Error('stop before running the agent');
    });
    await handleAppMentioned({
      client,
      context: { botUserId: 'UBOT', userId: 'U123' },
      event: { channel: 'C123', text: '<@UBOT> hello', ts: '1.0', user: 'U123' },
      logger: { error: mock.fn() },
      say,
      sayStream: mock.fn(),
    });

    assert.strictEqual(say.mock.callCount(), 0);
    assert.strictEqual(client.chat.postMessage.mock.callCount(), 1);
  });
});
