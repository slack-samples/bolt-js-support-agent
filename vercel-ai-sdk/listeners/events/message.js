import { CaseyDeps, runCasey } from '../../agent/index.js';
import { conversationStore } from '../../thread-context/index.js';
import { buildFeedbackBlocks } from '../views/feedback-builder.js';

/**
 * @param {import('@slack/types').MessageEvent} event
 * @returns {event is import('@slack/types').GenericMessageEvent}
 */
function isGenericMessageEvent(event) {
  return !('subtype' in event && event.subtype !== undefined);
}

/**
 * @param {import('@slack/types').GenericMessageEvent} event
 * @param {string | undefined} botUserId
 * @returns {boolean}
 */
function isAppMention(event, botUserId) {
  return event.text?.includes(`<@${botUserId}>`) ?? false;
}

/**
 * @typedef {{ event_type: 'issue_submission', event_payload: { user_id: string } }} IssueSubmissionMetadata
 */

/**
 * Issue submissions are posted by the bot with metadata so the agent can answer on behalf of the original user.
 * @param {import('@slack/types').GenericMessageEvent} event
 * @returns {IssueSubmissionMetadata | null}
 */
function getIssueMetadata(event) {
  const metadata = /** @type {any} */ (event).metadata;
  return metadata?.event_type === 'issue_submission' ? metadata : null;
}

/**
 * Handle messages sent to Casey via DM or in threads the bot is part of.
 * @param {import('@slack/bolt').AllMiddlewareArgs & import('@slack/bolt').SlackEventMiddlewareArgs<'message'>} args
 * @returns {Promise<void>}
 */
export async function handleMessage({ client, context, event, logger, say, sayStream, setStatus }) {
  if (!isGenericMessageEvent(event)) return;

  const issueMetadata = getIssueMetadata(event);

  if (event.bot_id && !issueMetadata) return;

  const isDm = event.channel_type === 'im';
  const isThreadReply = !!event.thread_ts;

  if (!isDm) {
    if (!isThreadReply) return;
    if (isAppMention(event, context.botUserId)) return;

    const hasOwnHistory =
      (await conversationStore.getHistory(
        event.channel,
        /** @type {string} */ (event.thread_ts),
        /** @type {string} */ (context.userId),
      )) !== null;
    if (!hasOwnHistory) return;
  }

  try {
    const channelId = event.channel;
    const text = event.text || '';
    const threadTs = event.thread_ts || event.ts;
    const userId = issueMetadata ? issueMetadata.event_payload.user_id : /** @type {string} */ (context.userId);

    const history = await conversationStore.getHistory(channelId, threadTs, userId);

    if (isDm && history === null) {
      await client.reactions.add({
        channel: channelId,
        timestamp: event.ts,
        name: 'eyes',
      });
    }

    await setStatus({
      status: 'Thinking…',
      loading_messages: [
        'Teaching the hamsters to type faster…',
        'Untangling the internet cables…',
        'Consulting the office goldfish…',
        'Polishing up the response just for you…',
        'Convincing the AI to stop overthinking…',
      ],
    });

    /** @type {import('ai').ModelMessage[]} */
    const messages = history ? [...history, { role: 'user', content: text }] : [{ role: 'user', content: text }];

    const deps = new CaseyDeps(client, userId, channelId, threadTs, event.ts, context.userToken);
    const result = await runCasey(messages, deps);

    const streamer = sayStream();
    await streamer.append({ markdown_text: result.text });
    const feedbackBlocks = buildFeedbackBlocks();
    await streamer.stop({ blocks: feedbackBlocks });

    await conversationStore.setHistory(channelId, threadTs, userId, result.messages);
  } catch (e) {
    logger.error(`Failed to handle message: ${e}`);
    await say({
      text: `:warning: Something went wrong! (${e})`,
      thread_ts: event.thread_ts || event.ts,
    });
  }
}
