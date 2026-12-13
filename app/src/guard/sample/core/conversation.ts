// The conversation: the three suggested requests, the scripted sample requests, and the fixed reply to free text.

import type { GuardClient, SendInput } from '../../client';
import { GuardError, type ChatBlock, type ChatMessage, type Conversation, type Picture, type Plan, type SampleRequestGroup } from '../../types';
import { planStepStatus } from '../rules';
import { SCENARIOS, type Scenario } from '../scenarios';
import { CONCEPT_REASON } from '../data/pictures';
import type { Core, RegisteredRequest } from '../kernel';

export function createConversation(core: Core): GuardClient['conversation'] {
  const { state, store } = core;

  function scenariosForProject(projectId: string): Scenario[] {
    const own = SCENARIOS.filter((s) => s.projectId === projectId);
    if (own.length === 3) return own;
    return [
      {
        id: `${projectId}:look-selection`,
        projectId,
        label: 'What is selected in the scene?',
        role: 'coordinator',
        request: { role: 'coordinator', requestKind: 'typed-action', action: 'selection.read' },
        text: 'Here is the selection in the Attached Scene.',
        resultTitle: 'Selection and current materials',
      },
      {
        id: `${projectId}:references`,
        projectId,
        label: 'List the references in this Project',
        role: 'coordinator',
        request: { role: 'coordinator', requestKind: 'typed-action', action: 'files.list' },
        text: 'These are the references in the Project folder.',
        resultTitle: 'References',
      },
      {
        id: `${projectId}:spend`,
        projectId,
        label: "Summarise this month's spend",
        role: 'coordinator',
        request: { role: 'coordinator', requestKind: 'typed-action', action: 'spend.summary' },
        text: 'Here is what this Project has spent this month.',
        resultTitle: 'Spend this month',
      },
    ];
  }

  function registeredFor(projectId: string): { group: string; request: RegisteredRequest }[] {
    return core.registered.filter((r) => r.request.projectId === projectId);
  }

  function conversationFor(projectId: string): Conversation {
    core.project(projectId);
    const quotes = Object.fromEntries(state.quotes.filter((q) => q.projectId === projectId).map((q) => [q.id, q]));
    const changes = Object.fromEntries(
      state.changes.filter((c) => c.projectId === projectId).map((c) => [c.id, core.changeView(c)]),
    );
    const plans: Record<string, Plan> = {};
    for (const plan of state.plans.filter((p) => p.projectId === projectId)) {
      plans[plan.id] = {
        ...plan,
        steps: plan.steps.map((step) => ({
          ...step,
          status: planStepStatus(
            step,
            step.quoteId ? quotes[step.quoteId] : undefined,
            step.changeId ? changes[step.changeId] : undefined,
          ),
        })),
      };
    }
    const proposals = Object.fromEntries(state.proposals.filter((p) => p.projectId === projectId).map((p) => [p.id, p]));
    return {
      projectId,
      messages: state.messages.filter((m) => m.projectId === projectId),
      plans,
      quotes,
      changes,
      proposals,
    };
  }

  /** What appears when a scenario's Quote is accepted. */
  function followUp(scenario: Scenario, quoteId: string): void {
    const f = scenario.followUp;
    if (!f) return;
    core.quoteRan[quoteId] = (quote) => {
      const picture: Picture = {
        id: store.nextId('other', 'pic'),
        projectId: quote.projectId,
        label: f.label,
        title: f.title,
        camera: f.camera,
        media: f.media,
        madeNote: {
          sourceRender: f.sourceRender,
          service: quote.connectorName,
          model: f.label === 'concept' ? 'Sketch' : 'Relight',
          instruction: f.instruction,
          costCents: quote.amountCents,
          date: core.now(),
        },
        watermarked: f.label === 'concept',
        preservationFlag: null,
        canSendToClient: f.label !== 'concept',
        cannotSendReason: f.label === 'concept' ? CONCEPT_REASON : null,
        sentToClientAt: null,
      };
      state.pictures.unshift(picture);
      core.say(quote.projectId, { kind: 'role', role: quote.role }, [
        { type: 'picture', pictureId: picture.id, media: picture.media, label: picture.label, caption: f.caption },
      ]);
    };
  }

  async function send(projectId: string, input: SendInput): Promise<void> {
    // An archived Project accepts no work, and a message is a request for work: nothing is recorded.
    const project = core.requireNotArchived(projectId);
    const person = core.person();
    const scenario = input.suggestionId ? scenariosForProject(projectId).find((s) => s.id === input.suggestionId) : undefined;
    const registered = input.suggestionId && !scenario ? registeredFor(projectId).find((r) => r.request.id === input.suggestionId) : undefined;
    if (input.suggestionId && !scenario && !registered) {
      throw new GuardError('not-found', `There is no suggested request ${input.suggestionId}.`);
    }
    const text = scenario ? scenario.label : registered ? registered.request.label : input.text.trim();
    const attachments = input.attachments ?? [];
    if (!text && attachments.length === 0) throw new GuardError('invalid-input', 'A message needs text or an attachment.');

    const blocks: ChatBlock[] = attachments.map((a) => ({
      type: 'attachment',
      fileName: a.fileName,
      media: a.media,
      withheldFromAi: project.setting === 'nda',
    }));
    if (text) blocks.push({ type: 'text', text });
    core.say(projectId, { kind: 'person', person }, blocks);

    await core.wait(core.latencyMs);

    if (registered) {
      const reply = await registered.request.run();
      const refused = reply.some((b) => b.type === 'refusal');
      core.say(projectId, refused ? { kind: 'guard' } : { kind: 'role', role: registered.request.role ?? 'coordinator' }, reply);
      return;
    }

    if (!scenario) {
      const replyBlocks: ChatBlock[] = [
        {
          type: 'text',
          text: 'This is sample data, so I cannot act on a new request. Sthyra OS is not connected to 3ds Max yet. The suggested requests below run against the sample Guard and show how it decides.',
        },
      ];
      if (project.setting === 'nda' && attachments.length > 0) {
        replyBlocks.push({
          type: 'text',
          text: 'On an NDA Project your attached pictures stay on this workstation and are withheld from the AI.',
        });
      }
      core.say(projectId, { kind: 'role', role: 'coordinator' }, replyBlocks);
      return;
    }

    const outcome = core.submit({ ...scenario.request, projectId, requestedBy: person });
    const lead: ChatBlock[] = scenario.text ? [{ type: 'text', text: scenario.text }] : [];
    let author: ChatMessage['author'] = { kind: 'role', role: scenario.role };
    let replyBlocks: ChatBlock[];
    switch (outcome.status) {
      case 'done':
        replyBlocks = [...lead, { type: 'look-result', title: scenario.resultTitle ?? 'Result', rows: outcome.rows }];
        break;
      case 'awaiting-decision':
        replyBlocks = [...lead, { type: 'change', changeId: outcome.changeId }];
        break;
      case 'applied-under-standing-approval':
        replyBlocks = [
          { type: 'notice', tone: 'info', text: 'Applied under your Standing Approval for this session.' },
          { type: 'change', changeId: outcome.changeId },
        ];
        break;
      case 'quoted':
        followUp(scenario, outcome.quoteId);
        replyBlocks = [...lead, { type: 'quote', quoteId: outcome.quoteId }];
        break;
      case 'refused':
        author = { kind: 'guard' };
        replyBlocks = [{ type: 'refusal', refusal: outcome.refusal }];
        break;
    }
    core.say(projectId, author, replyBlocks);
  }

  return {
    get: (projectId) => core.reply(() => conversationFor(projectId)),
    suggestions: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return scenariosForProject(projectId).map(({ id, label }) => ({ id, projectId, label }));
      }),
    send: (projectId, input) => send(projectId, input),
    sampleRequests: (projectId) =>
      core.reply((): SampleRequestGroup[] => {
        core.project(projectId);
        const groups: SampleRequestGroup[] = [
          { group: 'Suggested', requests: scenariosForProject(projectId).map(({ id, label }) => ({ id, projectId, label })) },
        ];
        for (const { group, request } of registeredFor(projectId)) {
          let entry = groups.find((g) => g.group === group);
          if (!entry) {
            entry = { group, requests: [] };
            groups.push(entry);
          }
          entry.requests.push({ id: request.id, projectId, label: request.label });
        }
        return groups;
      }),
  };
}
