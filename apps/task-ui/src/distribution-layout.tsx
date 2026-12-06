import { Button } from "@cloudflare/kumo/components/button";
import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { Text } from "@cloudflare/kumo/components/text";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";
import {
  TaskFrame,
  ResourceHeader,
  Section,
  LoadingState,
  EmptyState,
  TaskFeedbackRegion,
  TaskActions,
} from "../../../packages/ui/src/composition";
import {
  FeedAddress,
  DistributionReadiness,
  DistributionDestination,
} from "../../../packages/ui/src/distribution";
import type {
  DistributionReport,
  DistributionDraft,
  Destination,
} from "../../../packages/ui/src/distribution";
import type { TaskFeedback } from "../../../packages/ui/src/task-action";

type Provider = Destination["id"];

type DistributionLayoutProps = {
  slug: string;
  state:
    | { kind: "loading" }
    | { kind: "unavailable"; message: string; onRetry: () => void }
    | {
        kind: "ready";
        report: DistributionReport;
        drafts: Record<Provider, DistributionDraft>;
        canSave: boolean;
        busy: boolean;
        expanded: Provider | null;
        onExpand: (id: Provider | null) => void;
        onChange: (id: Provider, draft: DistributionDraft) => void;
        onSave: (id: Provider) => void;
        onReload: (id: Provider) => void;
        onCopy: () => void;
        onRefresh: () => void;
        onOpenLink?: (url: string, scope: Provider | "feed") => void;
        onReturn?: () => void;
        feedbackFor: (scope: string) => TaskFeedback | undefined;
      };
};

export function DistributionLayout({ slug, state }: DistributionLayoutProps) {
  return (
    <TaskFrame>
      <ResourceHeader
        title="Distribute podcast"
        subtitle={state.kind === "ready" ? state.report.title : slug}
      />
      <DistributionContent state={state} />
    </TaskFrame>
  );
}

function DistributionContent({ state }: Pick<DistributionLayoutProps, "state">) {
  if (state.kind === "loading") {
    return <LoadingState />;
  }

  if (state.kind === "unavailable") {
    return (
      <TaskActions
        feedback={{ kind: "error", message: state.message }}
        supporting={[{ label: "Try again", variant: "secondary", onAction: state.onRetry }]}
      />
    );
  }

  return (
    <>
      {!state.canSave && (
        <Text as="p" role="status">
          Read-only. Ask the owner for edit access.
        </Text>
      )}
      <LayerCard className="podstead-feed-card">
        <Section title="Feed">
          <FeedAddress
            feedUrl={state.report.feedUrl}
            ownerEmail={state.report.ownerEmail}
            onCopy={state.onCopy}
            onOpenLink={state.onOpenLink ? (url) => state.onOpenLink?.(url, "feed") : undefined}
          />
          <TaskFeedbackRegion feedback={state.feedbackFor("feed")} />
        </Section>
        <DistributionReadiness
          report={state.report}
          action={
            <Button
              variant="ghost"
              icon={ArrowsClockwiseIcon}
              disabled={state.busy}
              onClick={state.onRefresh}
            >
              Refresh readiness
            </Button>
          }
        />
        <TaskFeedbackRegion feedback={state.feedbackFor("readiness")} />
      </LayerCard>
      <Section
        title="Platforms"
        action={
          <Text variant="secondary">
            {state.report.providers.filter((p) => p.record.status === "listed").length} of{" "}
            {state.report.providers.length} listed
          </Text>
        }
      >
        {state.report.providers.length ? (
          <LayerCard className="podstead-destinations">
            {state.report.providers.map((destination) => (
              <DistributionDestination
                key={destination.id}
                destination={destination}
                feedUrl={state.report.feedUrl}
                value={state.drafts[destination.id]}
                disabled={state.busy}
                canSave={state.canSave}
                open={state.expanded === destination.id}
                onOpenChange={(open) => state.onExpand(open ? destination.id : null)}
                onChange={(draft) => state.onChange(destination.id, draft)}
                onSave={() => state.onSave(destination.id)}
                onReload={() => state.onReload(destination.id)}
                onOpenLink={
                  state.onOpenLink ? (url) => state.onOpenLink?.(url, destination.id) : undefined
                }
                feedback={state.feedbackFor(destination.id)}
              />
            ))}
          </LayerCard>
        ) : (
          <EmptyState message="No platforms available." />
        )}
      </Section>
      {state.onReturn && (
        <TaskActions
          feedback={state.feedbackFor("return")}
          supporting={[
            {
              label: "Return to agent",
              variant: "secondary",
              disabled: state.busy,
              onAction: state.onReturn,
            },
          ]}
        />
      )}
    </>
  );
}
