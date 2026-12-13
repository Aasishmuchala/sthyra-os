// A stand-in for the SDK's `query`, for tests: it records what it was called with and yields a scripted list of SDK
// messages, one list per call. It starts no process and opens no connection. The builders below make the few
// message shapes the loop reads; fields the loop never reads are left out.

import type { QueryFn, QueryOptions, SDKMessage } from './types.js';

/** One scripted step: a message to yield, or an error to throw at that point of the stream. */
export type ScriptStep = SDKMessage | { throws: Error };

export interface ScriptedQuery {
  query: QueryFn;
  /** Every call, in order. */
  calls: { prompt: string; options: QueryOptions }[];
}

/** Each call consumes the next script. A call with no script left throws. */
export function scriptedQuery(...scripts: ScriptStep[][]): ScriptedQuery {
  const calls: ScriptedQuery['calls'] = [];
  const query: QueryFn = ({ prompt, options }) => {
    calls.push({ prompt, options });
    const script = scripts[calls.length - 1];
    if (!script) throw new Error('The scripted query has no script left for this call.');
    return (async function* () {
      for (const step of script) {
        if ('throws' in step) throw step.throws;
        yield step;
      }
    })();
  };
  return { query, calls };
}

// ---------- message builders ----------

let uuidCount = 0;
const nextUuid = () => `00000000-0000-4000-8000-${String(++uuidCount).padStart(12, '0')}`;

/** The parts of a message the loop reads; the rest of the SDK's shape is not needed by a test. */
const asMessage = (shape: object): SDKMessage => shape as SDKMessage;

export interface FromRole {
  /** The id of the hand-over (the delegation tool's call) this message belongs to; absent for the Coordinator. */
  parentToolUseId?: string;
  /** The Role it was handed to, as the SDK names it on the message. */
  roleType?: string;
}

function assistant(content: object[], from: FromRole, extra: object = {}): SDKMessage {
  return asMessage({
    type: 'assistant',
    message: { id: `msg-${nextUuid()}`, type: 'message', role: 'assistant', model: 'scripted', content, stop_reason: null, stop_sequence: null },
    parent_tool_use_id: from.parentToolUseId ?? null,
    ...(from.roleType ? { subagent_type: from.roleType } : {}),
    uuid: nextUuid(),
    session_id: 'scripted',
    ...extra,
  });
}

export const scripted = {
  init(sessionId: string): SDKMessage {
    return asMessage({ type: 'system', subtype: 'init', session_id: sessionId, uuid: nextUuid(), tools: [], mcp_servers: [], model: 'scripted' });
  },

  text(text: string, from: FromRole = {}): SDKMessage {
    return assistant([{ type: 'text', text }], from);
  },

  /** A message the SDK makes from an error answer (for example a refused API call). */
  errorText(text: string, error: string): SDKMessage {
    return assistant([{ type: 'text', text }], {}, { error });
  },

  toolUse(id: string, name: string, input: object, from: FromRole = {}): SDKMessage {
    return assistant([{ type: 'tool_use', id, name, input }], from);
  },

  /** A tool's result. An object is sent as JSON text, as the Guard's MCP tools answer. */
  toolResult(toolUseId: string, content: string | object, from: FromRole & { isError?: boolean; replay?: boolean } = {}): SDKMessage {
    return scripted.toolResults([{ toolUseId, content, isError: from.isError }], from);
  },

  /** Several tools' results in one message, as the SDK sends results of calls made together. */
  toolResults(results: { toolUseId: string; content: string | object; isError?: boolean }[], from: FromRole & { replay?: boolean } = {}): SDKMessage {
    const parts = results.map(({ toolUseId, content, isError }) => ({
      type: 'tool_result',
      tool_use_id: toolUseId,
      content: [{ type: 'text', text: typeof content === 'string' ? content : JSON.stringify(content) }],
      is_error: isError ?? false,
    }));
    return asMessage({
      type: 'user', // conventions: allow user the SDK's message type for tool results
      message: { content: parts },
      parent_tool_use_id: from.parentToolUseId ?? null,
      ...(from.roleType ? { subagent_type: from.roleType } : {}),
      ...(from.replay ? { isReplay: true } : {}),
      uuid: nextUuid(),
      session_id: 'scripted',
    });
  },

  result(sessionId: string, options: { subtype?: 'success' | 'error_during_execution' | 'error_max_budget_usd'; isError?: boolean; startupFailure?: string } = {}): SDKMessage {
    const subtype = options.subtype ?? 'success';
    return asMessage({
      type: 'result',
      subtype,
      is_error: options.isError ?? subtype !== 'success',
      session_id: sessionId,
      uuid: nextUuid(),
      num_turns: 1,
      duration_ms: 0,
      duration_api_ms: 0,
      total_cost_usd: 0,
      stop_reason: null,
      permission_denials: [],
      ...(subtype === 'success' ? { result: '' } : { errors: [] }),
      ...(options.startupFailure ? { startup_failure_reason: options.startupFailure } : {}),
    });
  },
};
