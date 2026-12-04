import assert from 'node:assert';
import { beforeEach, describe, it, mock } from 'node:test';

import { setTracingDisabled, Usage } from '@openai/agents';

import { caseyAgent } from '../../../agent/index.js';
import { handleMessage } from '../../../listeners/events/message.js';
import { conversationStore, runStore } from '../../../thread-context/index.js';

setTracingDisabled(true);

describe('handleMessage', () => {
  let args;

  beforeEach(() => {
    conversationStore.setHistory('C123', '1.0', 'U123', []);
    args = {
      client: {
        agents: {
          sessions: {
            setStatus: mock.fn(async ({ status }) => {
              if (status === 'processing') throw new Error('stop before running the agent');
            }),
          },
        },
      },
      context: { botUserId: 'UBOT', userId: 'U123' },
      logger: { error: mock.fn() },
      say: mock.fn(async () => {}),
      sayStream: mock.fn(),
    };
  });

  it('handles a thread reply in a thread the agent is part of', async () => {
    const event = {
      channel: 'C123',
      channel_type: 'channel',
      text: 'and then?',
      thread_ts: '1.0',
      ts: '2.0',
      user: 'U123',
    };
    await handleMessage({ ...args, event });
    assert.deepStrictEqual(
      args.client.agents.sessions.setStatus.mock.calls.map((call) => call.arguments[0]),
      [
        { channel_id: 'C123', thread_ts: '1.0', status: 'processing' },
        { channel_id: 'C123', thread_ts: '1.0', status: 'active' },
      ],
    );
  });

  it('skips a thread reply that mentions the agent, which app_mention answers', async () => {
    const event = {
      channel: 'C123',
      channel_type: 'channel',
      text: '<@UBOT> and then?',
      thread_ts: '1.0',
      ts: '2.0',
      user: 'U123',
    };
    await handleMessage({ ...args, event });
    assert.strictEqual(args.client.agents.sessions.setStatus.mock.callCount(), 0);
  });

  it('handles a DM that mentions the agent, since app_mention skips DMs', async () => {
    const event = {
      channel: 'D123',
      channel_type: 'im',
      text: '<@UBOT> help',
      ts: '3.0',
      user: 'U123',
    };
    await handleMessage({ ...args, client: { ...args.client, reactions: { add: mock.fn(async () => {}) } }, event });
    assert.strictEqual(args.client.agents.sessions.setStatus.mock.calls[0].arguments[0].status, 'processing');
  });

  it('skips a thread reply from someone without their own session in the thread', async () => {
    const event = {
      channel: 'C123',
      channel_type: 'channel',
      text: 'what did you find?',
      thread_ts: '1.0',
      ts: '2.0',
      user: 'U456',
    };
    await handleMessage({ ...args, context: { ...args.context, userId: 'U456' }, event });
    assert.strictEqual(args.client.agents.sessions.setStatus.mock.callCount(), 0);
  });

  it('looks up an issue submission session under the submitter', async () => {
    const lookup = mock.method(conversationStore, 'getHistory', () => {
      throw new Error('stop before running the agent');
    });
    const event = {
      bot_id: 'B123',
      channel: 'D123',
      channel_type: 'im',
      metadata: { event_type: 'issue_submission', event_payload: { user_id: 'U789' } },
      text: '*Category:* Hardware',
      ts: '5.0',
    };
    await handleMessage({ ...args, context: { ...args.context, userId: 'UBOT' }, event });
    assert.deepStrictEqual(lookup.mock.calls[0].arguments, ['D123', '5.0', 'U789']);
    mock.restoreAll();
  });

  it('skips the reply when a stop lands after the agent finishes', async (t) => {
    const original = caseyAgent.model;
    caseyAgent.model = {
      async getResponse() {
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
    const stop = () => runStore.stopBefore('C123', '1.0', '3.0');
    caseyAgent.on('agent_end', stop);
    t.after(() => {
      caseyAgent.model = original;
      caseyAgent.off('agent_end', stop);
    });
    const event = {
      channel: 'C123',
      channel_type: 'channel',
      text: 'and then?',
      thread_ts: '1.0',
      ts: '2.0',
      user: 'U123',
    };
    await handleMessage({ ...args, client: { agents: { sessions: { setStatus: mock.fn(async () => {}) } } }, event });
    assert.strictEqual(args.sayStream.mock.callCount(), 0);
  });
});
