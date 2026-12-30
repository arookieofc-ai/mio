import type { ConnectorCloudFeature } from '../../../../shared/connectors/connector-cloud-contract'
import {
  CONNECTOR_CLOUD_POST_SCHEDULE_FEATURE,
  CONNECTOR_CLOUD_REPLY_CHOICES_FEATURE,
  CONNECTOR_CLOUD_SCOPED_ACTIONS_FEATURE,
  CONNECTOR_CLOUD_SLACK_TOOLS_FEATURE
} from '../../../../shared/connector-cloud-features'
import { isChatAppSource } from '../../../../shared/connectors/chat-app-registry'
import { CONNECTOR_SOURCE_NAMES } from '../../../../shared/connectors/external-conversation-link'
import {
  dispatchLocalConnectorAction,
  enforceScopedSource,
  scopeCloudResponse
} from './connector-act-scope'
import { ConnectorAct } from '../../../../shared/rpc-contract/connectors/connector-params'
import { botOfSession } from '../../../bots/bot-session-tabs'
import {
  LOOK_AROUND_REFUSAL,
  lookAroundConnectorVerbAllowed,
  REPLY_ONLY_REFUSAL
} from '../../../bots/bot-look-around-policy'
import { postConnectorAction } from '../../../connector-cloud/connector-actions'
import { actionGoesToSlack, slackActionArgs } from '../../../connector-cloud/connector-slack-text'
import { cloudConversation } from '../../../../shared/connectors/connector-cloud-contract'
import { chatPaneKey } from '../../../external-conversations/external-conversation-chat'
import { defineMethod, type RpcContext } from '../core'
import type { z } from 'zod'
import type { BotActingTurn } from '../../../bots/bot-request-asker'
import { botTurnFor } from '../../../bots/bot-turn-for'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { noteBotRequestPost } from './orchestration/messaging/bot-request-outcome'
import { connectorPostAttempts } from '../../../external-conversations/connector-post-attempts'
import { mioSignInServer } from '../../../bots/mio-sign-in-server'
import { connectorActionIntoThread } from '../../../connector-cloud/connector-action-into-thread'
import { mioCloudNeedsSignIn } from '../../../../shared/bots/host-mio-sign-in'
import {
  actFailure,
  ConnectorActError,
  localConnectorTextOnly,
  signedOutError
} from './connector-act-error'

export { actFailure, ConnectorActError } from './connector-act-error'

/** `slack find --search` with no place searches the Slack workspace of the conversation the run
 *  answers (its id starts with the workspace); elsewhere the bot names one. */
function searchedWorkspace(key: { source: string; externalId: string } | undefined): string {
  const workspace = key?.source === 'slack' ? key.externalId.split(':')[0] : undefined
  if (!workspace) {
    throw new ConnectorActError(
      'connector_invalid_request',
      'Name the Slack workspace to search: `mio slack find --search "<words>" --workspace <name>` (`mio bot connectors` lists them).'
    )
  }
  return `slack:${workspace}:workspace`
}

/** `turn`: the chat's running turn when the caller already read it, so it is not read again. */
export async function actAsBot(
  { sessionId, source, verb, ref, args }: z.infer<typeof ConnectorAct>,
  context: RpcContext,
  turn?: BotActingTurn
) {
  const { runtime } = context
  const bot = runtime.bots.enabled() ? botOfSession(runtime.bots, sessionId) : null
  if (!bot) {
    throw new ConnectorActError(
      'not_a_bot_session',
      "This isn't a bot's chat. Connector actions act as a bot: run them from a bot's chat or one of its automation runs."
    )
  }
  if (verb === 'reply') {
    const textOnly = localConnectorTextOnly(runtime, chatPaneKey(sessionId))
    if (textOnly) {
      throw textOnly
    }
  }
  if (runtime.lookAround.botOfTidyUp(sessionId)) {
    throw new ConnectorActError('look_around_reads_only', REPLY_ONLY_REFUSAL)
  }
  if (runtime.lookAround.botOfLook(sessionId) && !lookAroundConnectorVerbAllowed(verb, args)) {
    throw new ConnectorActError('look_around_reads_only', LOOK_AROUND_REFUSAL)
  }
  enforceScopedSource(source, ref, args.workspace)
  const localAnswer = await dispatchLocalConnectorAction(
    { bot, sessionId, source, verb, ref, args },
    context
  )
  if (localAnswer !== null) {
    return localAnswer
  }
  const cloud = runtime.getConnectorCloud()
  const features = cloud?.cloudFeatures()
  // Signed out, or a sign-in Mio Cloud refused after its hello (features stay cached): say so, and
  // on a headless server how it signs in, before calling a cloud that would refuse it.
  if (cloud && mioCloudNeedsSignIn(cloud.status())) {
    throw signedOutError({ server: mioSignInServer(runtime), botName: bot.name })
  }
  if (!cloud || !features) {
    throw new ConnectorActError(
      'connector_not_connected',
      "Mio isn't connected to Mio Cloud: sign in to Mio Cloud and connect a bot to Slack, Linear or GitHub, then try again."
    )
  }
  if (!features.has('actions' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_actions',
      "Mio Cloud doesn't take connector actions yet. Update Mio and try again later."
    )
  }
  const cloudSupportsScopedSource = features.has(CONNECTOR_CLOUD_SCOPED_ACTIONS_FEATURE)
  if (source && source !== 'slack' && isChatAppSource(source) && !cloudSupportsScopedSource) {
    throw new ConnectorActError(
      'cloud_lacks_actions',
      `Mio Cloud doesn't support scoped ${CONNECTOR_SOURCE_NAMES[source]} actions yet. Nothing sent. Update Mio and try again later.`
    )
  }
  if (verb === 'places' && !features.has('places' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_places',
      "Mio Cloud can't list the bot's workspaces yet. Update Mio, and find Slack channels with `mio slack find <name|link>`."
    )
  }
  // A titled post is an issue; a canvas or a list is titled too, and needs only Slack's verbs.
  if (verb === 'post' && args.title && !features.has('create' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_create',
      "Mio Cloud can't make issues yet. Say what the issue should be instead, and try again after Mio Cloud updates."
    )
  }
  if (verb === 'set' && !features.has('set' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_set',
      "Mio Cloud can't change issues yet. Say what should change instead, and try again after Mio Cloud updates."
    )
  }
  if (args.search && !features.has('find.search' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_search',
      "Mio Cloud can't search yet. Find a channel by its name or link with `mio slack find`."
    )
  }
  if (
    (verb === 'pin' || verb === 'canvas' || verb === 'list' || verb === 'scheduled') &&
    !features.has(CONNECTOR_CLOUD_SLACK_TOOLS_FEATURE)
  ) {
    throw new ConnectorActError(
      'cloud_lacks_slack_tools',
      "Mio Cloud can't do that in Slack yet; nothing was changed. Try again after Mio Cloud updates."
    )
  }
  if (args.postAt && !features.has(CONNECTOR_CLOUD_POST_SCHEDULE_FEATURE)) {
    throw new ConnectorActError(
      'cloud_lacks_schedule',
      "Mio Cloud can't post later yet; nothing was scheduled. Post it now, or try again after Mio Cloud updates."
    )
  }
  if ((args.stage || args.files) && !features.has('reply.files' satisfies ConnectorCloudFeature)) {
    throw new ConnectorActError(
      'cloud_lacks_reply_files',
      "Mio Cloud can't post several files in one reply yet; each file goes as its own message."
    )
  }
  // An older cloud refuses the field outright; this says what to do instead.
  if (args.choices && !features.has(CONNECTOR_CLOUD_REPLY_CHOICES_FEATURE)) {
    throw new ConnectorActError(
      'cloud_lacks_reply_choices',
      "Mio Cloud can't put buttons on a reply yet; nothing was posted. List the options in --text and ask them to answer in words."
    )
  }
  // A file's bytes go straight between the CLI and the source; an older cloud took them inline.
  if (
    (args.upload || args.stream || (verb === 'attach' && args.files)) &&
    !features.has('files.direct' satisfies ConnectorCloudFeature)
  ) {
    throw new ConnectorActError(
      'cloud_lacks_direct_files',
      "Mio Cloud can't take files from this version of Mio yet; nothing was sent. Try again after Mio Cloud updates."
    )
  }
  const signal = context.signal ?? new AbortController().signal
  const target = runtime.getExternalConversationSeam()?.replyTarget(chatPaneKey(sessionId))
  const conversation = target ? cloudConversation(target.key) : null
  const place = verb === 'find' && args.search && !ref ? searchedWorkspace(target?.key) : ref
  const actsFor = await botTurnFor(
    runtime,
    sessionId,
    { verifiedSessionId: sessionCallerOf(context.orchestrationCaller)?.sessionId },
    turn
  )
  // A post (its words, or a file and its comment) shows another Mio bot whom its turn acts for.
  // Any other verb says only owner: the cloud believes a host's other answer over its own record.
  const turnFor =
    verb === 'post' || verb === 'reply' || verb === 'attach' || actsFor === 'owner'
      ? actsFor
      : undefined
  // Asked again here, after the awaits above: a post for later must never go to a cloud that
  // has stopped saying it schedules.
  if (args.postAt && !cloud.cloudFeatures()?.has(CONNECTOR_CLOUD_POST_SCHEDULE_FEATURE)) {
    throw new ConnectorActError(
      'cloud_lacks_schedule',
      "Mio Cloud can't post later yet; nothing was scheduled. Post it now, or try again after Mio Cloud updates."
    )
  }
  const toSlack =
    source !== undefined
      ? source === 'slack'
      : actionGoesToSlack({ verb, ref, title: args.title, conversation })
  // Only a post into the thread the chat answers is its own answer; one elsewhere is other work,
  // and a staged file or scheduled post hasn't posted yet.
  const scheduled = verb === 'post' && args.postAt !== undefined
  const intoThread = connectorActionIntoThread({ verb, args, ref, conversation })
  const refused = intoThread
    ? connectorPostAttempts.attempted(chatPaneKey(sessionId), args.postId, target?.key.externalId)
    : () => {}
  const answer = await postConnectorAction(
    cloud,
    {
      botId: bot.id,
      ...(source && cloudSupportsScopedSource ? { source } : {}),
      verb,
      ...(place ? { ref: place } : {}),
      args: toSlack ? slackActionArgs(args) : args,
      ...(conversation ? { conversation } : {}),
      ...(conversation && target?.turnId != null ? { turnId: target.turnId } : {}),
      ...(turnFor ? { turnFor } : {})
    },
    signal
  )
  // Refused outright, by the source or the cloud: nothing reached the thread. An uncertain post
  // may have, so it stays counted.
  const certain = answer.ok
    ? !answer.value.ok && answer.value.refusal !== 'post_uncertain'
    : answer.status !== null && answer.status < 500 && answer.error !== 'post_uncertain'
  if (certain) {
    refused()
  }
  if (!answer.ok) {
    throw actFailure(verb, ref, answer, {
      server: mioSignInServer(runtime),
      botName: bot.name
    })
  }
  const scoped = scopeCloudResponse(source, answer.value)
  if (verb === 'post' && !scheduled && scoped.ok) {
    // Before the bot's next command, so a reply right after it knows the answer is already posted.
    await noteBotRequestPost(runtime, sessionId, ref).catch((error: unknown) =>
      console.warn('[bots] could not note a post for a bot request', error)
    )
  }
  // A reply lands in the conversation that woke the run, which the bot names as Mio does.
  return verb === 'reply' && scoped.ok && target
    ? { ...scoped, result: { ...scoped.result, place: target.place } }
    : scoped
}

// `mio slack ...`, `mio bot connectors` and `mio bot reply --react`: the calling chat names its bot; the cloud acts as it.
export const CONNECTOR_ACT_METHOD = defineMethod({
  name: 'connector.act',
  permission: 'workspace',
  params: ConnectorAct,
  handler: (params, context) => actAsBot(params, context)
})
