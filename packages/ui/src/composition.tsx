import React, { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { Button, LinkButton } from "@cloudflare/kumo/components/button";
import { Text } from "@cloudflare/kumo/components/text";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Collapsible } from "@cloudflare/kumo/components/collapsible";
import {
  ArrowUpRightIcon,
  CaretDownIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  InfoIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import type { TaskFeedback } from "./task-action";

export const TaskFrame = ({ children }: { children: ReactNode }) => (
  <main className="podstead-task">
    <div className="podstead-content">{children}</div>
  </main>
);

export function ResourceHeader({
  title,
  subtitle,
  description,
  application = "Podstead",
}: {
  title: string;
  subtitle?: string;
  description?: string;
  application?: string;
}) {
  return (
    <header className="podstead-header">
      <div className="podstead-context">
        <Text variant="secondary" as="span">
          {application}
        </Text>
        <span aria-hidden="true">/</span>
        <Text variant="secondary" as="span">
          {subtitle || "Podcast"}
        </Text>
      </div>
      <div className="podstead-text-group">
        <Text variant="heading" size="lg" as="h1">
          {title}
        </Text>
        {description && <Text variant="secondary">{description}</Text>}
      </div>
    </header>
  );
}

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
    <div className="podstead-range-field">
      <div className="podstead-section-heading">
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
    <section className="podstead-section" aria-labelledby={id}>
      <div className="podstead-section-heading">
        <div className="podstead-text-group">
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
  <div className="podstead-actions">{children}</div>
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
  <div className="podstead-feedback" role="status">
    <CircleNotchIcon size={16} aria-hidden="true" />
    <Text>Loading…</Text>
  </div>
);

export const EmptyState = ({ message }: { message: string }) => (
  <Text variant="secondary">{message}</Text>
);

export const ErrorState = ({ message }: { message: string }) => (
  <Banner variant="error" role="alert" description={message} className="podstead-error" />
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
    <div role="status" aria-live="polite" className="podstead-feedback" data-tone={tone}>
      {message && (
        <>
          <Icon size={16} aria-hidden="true" />
          <Text>{message}</Text>
        </>
      )}
    </div>
  );
}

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
      <div ref={ref} tabIndex={-1} className="podstead-feedback-error">
        <ErrorState message={feedback.message} />
      </div>
    );
  }

  if (feedback.kind === "pending") {
    return (
      <div className="podstead-feedback" role="status">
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
    <div className="podstead-fields">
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

export function ExternalLink({
  url,
  onOpen,
  children,
  variant = "ghost",
}: {
  url: string;
  onOpen?: (url: string) => void;
  children: ReactNode;
  variant?: "secondary" | "ghost";
}) {
  return (
    <LinkButton
      href={url}
      external
      variant={variant}
      onClick={
        onOpen
          ? (event) => {
              event.preventDefault();
              onOpen(url);
            }
          : undefined
      }
    >
      {children}
      <ArrowUpRightIcon size={16} aria-hidden="true" />
    </LinkButton>
  );
}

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
    <section className="podstead-disclosure" aria-labelledby={id}>
      <Collapsible.Root open={open} onOpenChange={onOpenChange}>
        <h3>
          <Collapsible.Trigger className="podstead-disclosure-trigger">
            {leading && (
              <span className="podstead-row-icon" aria-hidden="true">
                {leading}
              </span>
            )}
            <span className="podstead-row-copy">
              <Text variant="heading" as="span" id={id}>
                {title}
              </Text>
              {summary}
            </span>
            <CaretDownIcon size={16} aria-hidden="true" className="podstead-chevron" />
          </Collapsible.Trigger>
        </h3>
        <Collapsible.Panel keepMounted className="podstead-disclosure-panel">
          <div className="podstead-panel-content">{children}</div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </section>
  );
}
