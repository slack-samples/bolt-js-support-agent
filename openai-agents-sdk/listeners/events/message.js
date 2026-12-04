import { CaseyDeps, runCasey } from '../../agent/index.js';
import { conversationStore, runStore } from '../../thread-context/index.js';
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
export async function handleMessage({ client, context, event, logger, say, sayStream }) {
  // Skip message subtypes (edits, deletes, etc.)
  if (!isGenericMessageEvent(event)) return;

  // Issue submissions are posted by the bot with metadata so the message
  // handler can run the agent on behalf of the original user.
  const issueMetadata = getIssueMetadata(event);

  // Skip bot messages that are not issue submissions.
  if (event.bot_id && !issueMetadata) return;

  const isDm = event.channel_type === 'im';
  const isThreadReply = !!event.thread_ts;

  if (isDm) {
    // DMs are always handled
  } else if (isThreadReply) {
    if (isAppMention(event, context.botUserId)) return;

    const hasOwnHistory =
      conversationStore.getHistory(
        event.channel,
        /** @type {string} */ (event.thread_ts),
        /** @type {string} */ (context.userId),
      ) !== null;
    if (!hasOwnHistory) return;
  } else {
    // Top-level channel messages are handled by app_mentioned
    return;
  }

  const run = runStore.start(event.channel, event.thread_ts || event.ts, event.ts);
  try {
    const channelId = event.channel;
    const text = event.text || '';
    const threadTs = event.thread_ts || event.ts;

    // For issue submissions the bot posted the message, so the real
    // user_id comes from the metadata rather than the event context.
    const userId = issueMetadata ? issueMetadata.event_payload.user_id : /** @type {string} */ (context.userId);

    // Get conversation history
    const history = conversationStore.getHistory(channelId, threadTs, userId);

    // Add eyes reaction only to the first message (DMs only — channel
    // threads already have the reaction from the initial app_mention)
    if (isDm && history === null) {
      await client.reactions.add({
        channel: channelId,
        timestamp: event.ts,
        name: 'eyes',
      });
    }

    await client.agents.sessions.setStatus({ channel_id: channelId, thread_ts: threadTs, status: 'processing' });

    // Run the agent
    /** @type {string | import('@openai/agents').AgentInputItem[]} */
    const inputItems = history ? [...history, { role: 'user', content: text }] : text;

    const deps = new CaseyDeps(client, userId, channelId, threadTs, event.ts, context.userToken);
    const result = await runCasey(inputItems, deps, run.signal);
    if (run.signal.aborted) return;

    // Stream response in thread with feedback buttons
    const streamer = sayStream();
    await streamer.append({ markdown_text: result.finalOutput });
    const feedbackBlocks = buildFeedbackBlocks();
    await streamer.stop({ blocks: feedbackBlocks });

    // Store conversation history
    conversationStore.setHistory(channelId, threadTs, userId, result.history);
  } catch (e) {
    if (run.signal.aborted) return;
    logger.error(`Failed to handle message: ${e}`);
    try {
      await say({
        text: `:warning: Something went wrong! (${e})`,
        thread_ts: event.thread_ts || event.ts,
      });
    } finally {
      await client.agents.sessions.setStatus({
        channel_id: event.channel,
        thread_ts: event.thread_ts || event.ts,
        status: 'active',
      });
    }
  } finally {
    runStore.finish(event.channel, event.thread_ts || event.ts, run);
  }
}
