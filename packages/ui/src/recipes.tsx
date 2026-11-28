import React from "react";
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
} from "./composition";
import {
  FeedAddress,
  DistributionReadiness,
  DistributionDestination,
  type DistributionReport,
  type DistributionDraft,
  type Destination,
} from "./distribution";
import type { TaskFeedback } from "./task-action";

type Provider = Destination["id"];
export type DistributionRecipeProps = {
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

/** Data and named actions in; the recipe owns structure, hierarchy and disclosure. */
export function DistributionRecipe({ slug, state }: DistributionRecipeProps) {
  return (
    <TaskFrame>
      <ResourceHeader
        title="Distribute podcast"
        subtitle={state.kind === "ready" ? state.report.title : slug}
      />
      {state.kind === "loading" ? (
        <LoadingState />
      ) : state.kind === "unavailable" ? (
        <TaskActions
          feedback={{ kind: "error", message: state.message }}
          supporting={[{ label: "Try again", variant: "secondary", onAction: state.onRetry }]}
        />
      ) : (
        <>
          {!state.canSave && (
            <Text as="p" role="status">
              Read-only. Ask the owner for edit access.
            </Text>
          )}
          <LayerCard className="r2cast-feed-card">
            <Section title="Feed">
              <FeedAddress
                feedUrl={state.report.feedUrl}
                ownerEmail={state.report.ownerEmail}
                onCopy={state.onCopy}
                onOpenLink={state.onOpenLink ? (url) => state.onOpenLink!(url, "feed") : undefined}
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
              <LayerCard className="r2cast-destinations">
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
                      state.onOpenLink ? (url) => state.onOpenLink!(url, destination.id) : undefined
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
      )}
    </TaskFrame>
  );
}
