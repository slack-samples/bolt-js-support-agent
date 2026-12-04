import { runStore } from '../../thread-context/index.js';

/**
 * @param {import('@slack/bolt').AllMiddlewareArgs & import('@slack/bolt').SlackEventMiddlewareArgs<'agent_session_stopped'>} args
 * @returns {Promise<void>}
 */
export async function handleAgentSessionStopped({ client, event }) {
  runStore.stopBefore(event.channel, event.thread_ts, event.event_ts);
  try {
    await client.agents.sessions.setStatus({ channel_id: event.channel, thread_ts: event.thread_ts, status: 'active' });
  } finally {
    await client.chat.postMessage({ channel: event.channel, thread_ts: event.thread_ts, text: 'Stopped.' });
  }
}
