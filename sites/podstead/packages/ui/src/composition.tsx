import React, { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { Button } from "@cloudflare/kumo/components/button";
import { Text } from "@cloudflare/kumo/components/text";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Collapsible } from "@cloudflare/kumo/components/collapsible";
import {
  CaretDownIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  InfoIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import type { TaskFeedback } from "./task-action";

/** Shared composition rules live here and in style.css; see docs/ui-design.md. */
export const TaskFrame = ({ children }: { children: ReactNode }) => (
  <main className="r2cast-task">
    <div className="r2cast-content">{children}</div>
  </main>
);

export function ResourceHeader({
  title,
  subtitle,
  description,
  application = "R2cast",
}: {
  title: string;
  subtitle?: string;
  description?: string;
  application?: string;
}) {
  return (
    <header className="r2cast-header">
      <div className="r2cast-context">
        <Text variant="secondary" as="span">
          {application}
        </Text>
        <span aria-hidden="true">/</span>
        <Text variant="secondary" as="span">
          {subtitle || "Podcast"}
        </Text>
      </div>
      <div className="r2cast-text-group">
        <Text variant="heading" size="lg" as="h1">
          {title}
        </Text>
        {description && <Text variant="secondary">{description}</Text>}
      </div>
    </header>
  );
}

/** Native range preserves keyboard adjustment and a large phone hit target. */
export function RangeField({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const id = useId();

  return (
    <div className="r2cast-range-field">
      <div className="r2cast-section-heading">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>
          {value}
          {unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${value}${unit}`}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <section className="r2cast-section" aria-labelledby={id}>
      <div className="r2cast-section-heading">
        <div className="r2cast-text-group">
          <Text variant="heading" as="h2" id={id}>
            {title}
          </Text>
          {description && <Text variant="secondary">{description}</Text>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const ActionBar = ({ children }: { children: ReactNode }) => (
  <div className="r2cast-actions">{children}</div>
);

export function StatusBadge({
  status,
  tone = "neutral",
}: {
  status: string;
  tone?: "neutral" | "success" | "warning" | "error";
}) {
  return <Badge variant={tone === "neutral" ? "secondary" : tone}>{status}</Badge>;
}

export const LoadingState = () => (
  <div className="r2cast-feedback" role="status">
    <CircleNotchIcon size={16} aria-hidden="true" />
    <Text>Loading…</Text>
  </div>
);

export const EmptyState = ({ message }: { message: string }) => (
  <Text variant="secondary">{message}</Text>
);

export const ErrorState = ({ message }: { message: string }) => (
  <Banner variant="error" role="alert" description={message} className="r2cast-error" />
);

export function TaskStatus({
  message,
  tone = "info",
}: {
  message: string;
  tone?: "success" | "info" | "warning";
}) {
  const Icon = { success: CheckCircleIcon, warning: WarningCircleIcon, info: InfoIcon }[tone];

  return (
    <div role="status" aria-live="polite" className="r2cast-feedback" data-tone={tone}>
      {message && (
        <>
          <Icon size={16} aria-hidden="true" />
          <Text>{message}</Text>
        </>
      )}
    </div>
  );
}

/** Errors receive focus after the owning recipe reveals their region; success never steals it. */
export function TaskFeedbackRegion({ feedback }: { feedback?: TaskFeedback }) {
  const ref = useRef<HTMLDivElement>(null);
  const isError = feedback?.kind === "error" || feedback?.kind === "conflict";
  useEffect(() => {
    if (isError) {
      ref.current?.focus();
    }
  }, [feedback, isError]);

  if (!feedback) {
    return null;
  }

  if (isError) {
    return (
      <div ref={ref} tabIndex={-1} className="r2cast-feedback-error">
        <ErrorState message={feedback.message} />
      </div>
    );
  }

  if (feedback.kind === "pending") {
    return (
      <div className="r2cast-feedback" role="status">
        <CircleNotchIcon size={16} aria-hidden="true" />
        <Text>{feedback.message}</Text>
      </div>
    );
  }

  if (feedback.kind === "notice") {
    return <TaskStatus message={feedback.message} tone={feedback.tone} />;
  }

  return null;
}

export type TaskAction = { label: string; onAction: () => void; disabled?: boolean };

type SupportingAction = TaskAction & { variant: "secondary" | "ghost" };

/** Cardinality and styling are owned here, not chosen independently by each form. */
export function TaskActions({
  primary,
  supporting = [],
  feedback,
}: {
  primary?: TaskAction;
  supporting?:
    readonly [] | readonly [SupportingAction] | readonly [SupportingAction, SupportingAction];
  feedback?: TaskFeedback;
}) {
  return (
    <div className="r2cast-fields">
      <TaskFeedbackRegion feedback={feedback} />
      <ActionBar>
        {primary && (
          <Button variant="primary" disabled={primary.disabled} onClick={primary.onAction}>
            {primary.label}
          </Button>
        )}
        {supporting.map((action) => (
          <Button
            key={action.label}
            variant={action.variant}
            disabled={action.disabled}
            onClick={action.onAction}
          >
            {action.label}
          </Button>
        ))}
      </ActionBar>
    </div>
  );
}

/** A controlled, keyboard-operable row. Keep draft data above the disclosure. */
export function DisclosureRow({
  title,
  leading,
  summary,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  leading?: ReactNode;
  summary?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <section className="r2cast-disclosure" aria-labelledby={id}>
      <Collapsible.Root open={open} onOpenChange={onOpenChange}>
        <h3>
          <Collapsible.Trigger
            className="r2cast-disclosure-trigger"
            aria-label={`${title} details`}
          >
            {leading && (
              <span className="r2cast-row-icon" aria-hidden="true">
                {leading}
              </span>
            )}
            <span className="r2cast-row-copy">
              <Text variant="heading" as="span" id={id}>
                {title}
              </Text>
              {summary}
            </span>
            <CaretDownIcon size={16} aria-hidden="true" className="r2cast-chevron" />
          </Collapsible.Trigger>
        </h3>
        <Collapsible.Panel keepMounted className="r2cast-disclosure-panel">
          <div className="r2cast-panel-content">{children}</div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </section>
  );
}
