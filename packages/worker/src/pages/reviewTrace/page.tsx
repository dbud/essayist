import {
  type Artifact,
  groupTraceNodes,
  type ModelCallRecord,
  type ReviewPlan,
  type ReviewRun,
  type ReviewRunStatus,
  stepByNode,
  type TraceEvent,
  type TraceNodeView,
} from "@essayist/core";
import { DateTime, Option } from "effect";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Brain,
  Cpu,
  Milestone,
  MoveLeft,
  RefreshCw,
  Type,
} from "lucide-preact";
import type { ComponentChildren } from "preact";

import type { UserData } from "#/app/state.ts";
import Navigation from "#/components/admin/Navigation.tsx";
import MarkdownView from "#/components/MarkdownView.tsx";
import { editorPath } from "#/pages/editor/editorPath.ts";
import { workspaceParam } from "#/pages/editor/workspaceParam.ts";

function statusBadge(status: ReviewRunStatus) {
  const classes =
    status === "completed"
      ? "badge badge--success"
      : status === "failed"
        ? "badge badge--error"
        : "badge badge--warning";
  return <span class={classes}>{status}</span>;
}

/** Editor URL that opens the file of the run. */
function editorHref(wsId: string, path: string): string {
  return editorPath(workspaceParam(wsId), path);
}

function duration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? "";
}

function TokenUsage({ inputTokens, outputTokens }: { inputTokens: number; outputTokens: number }) {
  return (
    <span class="flex gap-1">
      <ArrowDown size={14} />
      {inputTokens}
      <ArrowUp size={14} />
      {outputTokens}
    </span>
  );
}

/** Full-width row that opens a section; the tone picks the title style. */
function SectionHeader({
  title,
  meta,
  tone = "ink",
}: {
  title: ComponentChildren;
  meta?: ComponentChildren;
  /** step for the red step headers, idle for nodes without a model call. */
  tone?: "ink" | "step" | "idle";
}) {
  const titleClass = `swiss-cell min-w-0 flex-1 ${
    tone === "step" ? "swiss-cell--accent" : tone === "idle" ? "striped" : "swiss-cell--ink"
  }`;
  return (
    <div class="col-span-3 flex swiss-stack">
      <div class={titleClass}>{title}</div>
      {meta}
    </div>
  );
}

function PromptRow({ system, prompt }: { system: string; prompt: string }) {
  return (
    <>
      {system !== "" && <TextRow label="system" text={system} />}
      <TextRow label="prompt" text={prompt} />
    </>
  );
}

function TextRow({ label, text }: { label: string; text: string }) {
  return (
    <>
      <div class="swiss-cell--data">
        <Type size={14} />
        {label}
      </div>
      <div class="swiss-cell--data col-span-2 min-w-0 max-h-72 overflow-y-auto break-words">
        <MarkdownView content={text} class="code-wrap min-w-0" />
      </div>
    </>
  );
}

function ReasoningRow({ text }: { text: string }) {
  return (
    <>
      <div class="swiss-cell--data">
        <Brain size={14} />
        thinking
      </div>
      <div class="swiss-cell--data col-span-2 min-w-0 max-h-72 overflow-y-auto break-words">
        <MarkdownView content={text} class="code-wrap min-w-0" />
      </div>
    </>
  );
}

function InvalidReplyRow({ raw, error }: { raw: string; error: string }) {
  return (
    <>
      <div class="swiss-cell--data">
        <AlertTriangle size={14} />
        invalid reply
      </div>
      <div class="swiss-cell--data col-span-2 min-w-0 max-h-72 overflow-y-auto break-words">
        <div class="flex flex-col gap-2">
          <div class="text-xs text-error">{error}</div>
          <pre class="min-w-0 whitespace-pre-wrap font-mono">{raw}</pre>
        </div>
      </div>
    </>
  );
}

function RetryRow({ attempt, error }: { attempt: number; error: string }) {
  return (
    <>
      <div class="swiss-cell--data">
        <RefreshCw size={14} />
        retried
      </div>
      <div class="swiss-cell--data col-span-2 min-w-0 break-words">
        <div class="flex flex-col gap-1">
          <span class="text-xs text-ink">attempt {attempt} failed</span>
          <div class="text-xs text-error">{error}</div>
        </div>
      </div>
    </>
  );
}

function ArtifactRow({ artifact }: { artifact: Artifact }) {
  return (
    <>
      <div class="swiss-cell--data">
        <ArrowRight size={14} />
        {artifact.type}
      </div>
      <div class="swiss-cell--data col-span-2 min-w-0 max-h-72 overflow-y-auto break-words">
        <pre class="min-w-0 whitespace-pre-wrap font-mono">{pretty(artifact.data)}</pre>
      </div>
    </>
  );
}

function ModelCallRow({ call }: { call: ModelCallRecord }) {
  const cost = call.usage?.cost;
  return (
    <>
      <div class="swiss-cell--data">
        <Cpu size={14} />
        model
      </div>
      <div class="swiss-cell--data col-span-2 min-w-0 break-words gap-2">
        <span>{call.model}</span>
        <span>{(call.durationMs / 1000).toFixed(1)}s</span>
        <span>{cost !== undefined && cost > 0 && `$${cost.toFixed(4)}`}</span>
      </div>
    </>
  );
}

type NodeEvent = TraceNodeView["events"][number];

function EventRow({ event }: { event: NodeEvent }) {
  switch (event.type) {
    case "prompt":
      return <PromptRow system={event.system} prompt={event.prompt} />;
    case "reasoning":
      return <ReasoningRow text={event.text} />;
    case "invalid_reply":
      return <InvalidReplyRow raw={event.raw} error={event.error} />;
    case "retry":
      return <RetryRow attempt={event.attempt} error={event.error} />;
    case "model_call":
      return <ModelCallRow call={event.call} />;
  }
}

function NodeSection({ node }: { node: TraceNodeView }) {
  let inputTokens = 0;
  let outputTokens = 0;
  let cost = 0;
  for (const event of node.events) {
    if (event.type !== "model_call" || !event.call.usage) continue;
    inputTokens += event.call.usage.inputTokens;
    outputTokens += event.call.usage.outputTokens;
    cost += event.call.usage.cost ?? 0;
  }
  const done = node.status === "completed" || node.status === "failed" || node.status === "skipped";
  // A node without a model call (an input, a commit, a forward, an idle repair) is drawn as a muted
  // stripe.
  const idle = node.events.every((event) => event.type !== "model_call");
  const metaCell = `swiss-cell shrink-0 ${idle ? "striped" : "swiss-cell--ink"}`;
  return (
    <>
      <SectionHeader
        title={
          <span class="flex gap-2">
            <Milestone size={14} />
            {node.nodeId}
          </span>
        }
        tone={idle ? "idle" : "ink"}
        meta={
          <>
            {node.status === "failed" && (
              <div class={metaCell}>
                <span class="badge badge--error self-start">failed</span>
              </div>
            )}
            {node.status === "blocked" && (
              <div class={metaCell}>
                <span class="badge badge--warning self-start">blocked</span>
              </div>
            )}
            {node.status === "skipped" && (
              <div class={metaCell}>
                <span class="badge badge--surface self-start">skipped</span>
              </div>
            )}
            {done && node.startedAt !== undefined && node.completedAt !== undefined && (
              <div class={metaCell}>{duration(node.completedAt - node.startedAt)}</div>
            )}
            {(inputTokens > 0 || outputTokens > 0) && (
              <div class={metaCell}>
                <TokenUsage inputTokens={inputTokens} outputTokens={outputTokens} />
                {cost > 0 && ` · $${cost.toFixed(4)}`}
              </div>
            )}
          </>
        }
      />
      {node.status === "failed" && node.error && (
        <div class="swiss-cell--data col-span-3 min-w-0 break-words">{node.error}</div>
      )}
      {(node.status === "blocked" || node.status === "skipped") && node.reason && (
        <div class="swiss-cell--data col-span-3 min-w-0 break-words">{node.reason}</div>
      )}
      {node.events.map((event, i) => (
        <EventRow key={i} event={event} />
      ))}
      {node.artifacts?.map((artifact, i) => (
        <ArtifactRow key={i} artifact={artifact} />
      ))}
    </>
  );
}

/** The nodes of the run inputs, then the nodes of each started step, in the order of the pass. */
function groupSteps(nodes: readonly TraceNodeView[], plan: ReviewPlan) {
  const stepOf = stepByNode(plan);
  const steps = plan
    .keys()
    .map((step) => ({ step, nodes: nodes.filter(({ nodeId }) => stepOf.get(nodeId) === step) }))
    .filter((group) => group.nodes.length > 0)
    .toArray();
  return { inputs: nodes.filter(({ nodeId }) => !stepOf.has(nodeId)), steps };
}

export default function ReviewTracePage({
  wsId,
  path,
  run,
  plan,
  trace,
  user,
}: {
  wsId: string;
  path: string;
  run: ReviewRun;
  plan: ReviewPlan;
  trace: TraceEvent[];
  user: UserData;
}) {
  const view = groupTraceNodes(trace);
  const startedAt = DateTime.toEpochMillis(run.startedAt);
  const completedAt = Option.getOrUndefined(Option.map(run.completedAt, DateTime.toEpochMillis));
  const { inputs, steps } = groupSteps(view.nodes, plan);
  return (
    <div class="flex flex-1 min-h-0">
      <main class="flex flex-1 flex-col swiss-stack swiss-stack--col min-h-0 @container">
        <Navigation user={user}>
          <div class="flex swiss-stack swiss-stack--row">
            <a href={editorHref(wsId, path)} class="swiss-btn">
              <MoveLeft size={16} />
            </a>
            <div class="swiss-cell">Review trace</div>
          </div>
        </Navigation>
        <div class="z-toolbar flex flex-col bg-surface shadow-md">
          <div class="content-layout">
            <div class="content-main min-w-0">
              <div class="flex swiss-stack swiss-stack--row">
                <div class="swiss-cell shrink-0">
                  <span class="self-start">{statusBadge(run.status)}</span>
                </div>
                <div class="swiss-cell min-w-0 flex-1 truncate">{path}</div>
                <div class="swiss-cell shrink-0">
                  {new Date(startedAt).toLocaleString()}
                  {completedAt !== undefined && ` (${duration(completedAt - startedAt)})`}
                </div>
                <div class="swiss-cell shrink-0">
                  <TokenUsage
                    inputTokens={view.totals.inputTokens}
                    outputTokens={view.totals.outputTokens}
                  />
                  {view.totals.cost > 0 && ` · $${view.totals.cost.toFixed(4)}`}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto bg-surface">
          <div class="content-layout">
            <div class="content-main min-w-0 py-10">
              {view.nodes.length === 0 && view.orphans.length === 0 ? (
                <div class="swiss-cell--data">No trace events recorded.</div>
              ) : (
                <div class="grid grid-cols-3 swiss-stack swiss-stack--col swiss-stack--row">
                  {inputs.map((node) => (
                    <NodeSection key={node.nodeId} node={node} />
                  ))}
                  {steps.flatMap(({ step, nodes }) => [
                    <SectionHeader key={`step-${step}`} title={step} tone="step" />,
                    ...nodes.map((node) => <NodeSection key={node.nodeId} node={node} />),
                  ])}
                  {view.orphans.map((event) => (
                    <div class="swiss-cell--data col-span-3 min-w-0" key={event.seq}>
                      {pretty(event)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
