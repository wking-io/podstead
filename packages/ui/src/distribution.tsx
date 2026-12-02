import React, { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, LinkButton } from "@cloudflare/kumo/components/button";
import { Input, Textarea } from "@cloudflare/kumo/components/input";
import { Text } from "@cloudflare/kumo/components/text";
import { Collapsible } from "@cloudflare/kumo/components/collapsible";
import { Banner } from "@cloudflare/kumo/components/banner";
import {
  ApplePodcastsLogoIcon,
  SpotifyLogoIcon,
  AmazonLogoIcon,
  RssIcon,
  CopyIcon,
  ArrowUpRightIcon,
  CheckCircleIcon,
  WarningCircleIcon,
  CaretDownIcon,
} from "@phosphor-icons/react";
import { Schema } from "effect";
import { DistributionInput } from "@podstead/contracts";
import type { Output, EncodedInput } from "@podstead/contracts";
import { ActionBar, DisclosureRow, StatusBadge, TaskActions } from "./composition";
import type { TaskFeedback } from "./task-action";

export type DistributionReport = Output<"get_distribution">;

export type DistributionDraft = EncodedInput<"save_distribution">["record"];

export type Destination = DistributionReport["providers"][number];

const statuses = {
  not_submitted: "Not submitted",
  submitted: "Awaiting listing",
  listed: "Listed",
  needs_attention: "Needs attention",
} as const;

const statusTones = {
  listed: "success",
  needs_attention: "warning",
  not_submitted: "neutral",
  submitted: "neutral",
} as const;

const providerIcons = {
  apple: ApplePodcastsLogoIcon,
  spotify: SpotifyLogoIcon,
  amazon: AmazonLogoIcon,
  podcast_index: RssIcon,
};

function ExternalLink({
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

export function FeedAddress({
  feedUrl,
  ownerEmail,
  onCopy,
  onOpenLink,
}: {
  feedUrl: string;
  ownerEmail: string;
  onCopy: () => void;
  onOpenLink?: (url: string) => void;
}) {
  return (
    <div className="podstead-fields">
      <div className="podstead-feed-address">
        <Input aria-label="RSS feed" value={feedUrl} readOnly onFocus={(e) => e.target.select()} />
        <Button variant="secondary" icon={CopyIcon} onClick={onCopy}>
          Copy RSS feed
        </Button>
      </div>
      <div className="podstead-feed-meta">
        <div className="podstead-text-group">
          <Text variant="secondary" as="span">
            Verification email
          </Text>
          <Text as="span">{ownerEmail || "Not set"}</Text>
        </div>
        <ExternalLink url={feedUrl} onOpen={onOpenLink}>
          Open public feed
        </ExternalLink>
      </div>
    </div>
  );
}

export function DistributionReadiness({
  report,
  action,
}: {
  report: DistributionReport;
  action?: ReactNode;
}) {
  const [open, setOpen] = useState(!report.ready);
  const [previousReady, setPreviousReady] = useState(report.ready);

  if (previousReady !== report.ready) {
    setPreviousReady(report.ready);

    if (!report.ready) {
      setOpen(true);
    }
  }

  const passed = report.checks.filter((check) => check.passed).length;
  const Icon = report.ready ? CheckCircleIcon : WarningCircleIcon;

  return (
    <Collapsible.Root className="podstead-readiness" open={open} onOpenChange={setOpen}>
      <Collapsible.Trigger className="podstead-readiness-trigger" aria-label="Readiness checks">
        <Icon
          size={20}
          aria-hidden="true"
          className={report.ready ? "podstead-success" : "podstead-warning"}
        />
        <span className="podstead-text-group">
          <Text as="span" bold>
            {report.ready ? "Ready for platform review" : "Needs attention before submission"}
          </Text>
          <Text variant="secondary" as="span">
            {passed} of {report.checks.length} checks passed
          </Text>
        </span>
        <CaretDownIcon size={16} className="podstead-chevron" aria-hidden="true" />
      </Collapsible.Trigger>
      <Collapsible.Panel keepMounted className="podstead-readiness-panel">
        <div className="podstead-fields">
          <Text variant="heading" as="h2">
            Readiness checks
          </Text>
          <ul className="podstead-checks">
            {report.checks.map((check) => (
              <li key={check.id}>
                {check.passed ? (
                  <CheckCircleIcon size={16} className="podstead-success" aria-hidden="true" />
                ) : (
                  <WarningCircleIcon size={16} className="podstead-warning" aria-hidden="true" />
                )}
                <div className="podstead-text-group">
                  <Text as="span" bold>
                    {check.label}
                    <span className="podstead-sr-only">
                      : {check.passed ? "Passed" : "Needs attention"}
                    </span>
                  </Text>
                  {!check.passed && <Text variant="secondary">{check.detail}</Text>}
                </div>
              </li>
            ))}
          </ul>
          <Text variant="secondary">Feed checks only; platforms review separately.</Text>
          <div className="podstead-feed-meta">
            <Text variant="secondary">Checked {new Date(report.checkedAt).toLocaleString()}</Text>
            {action}
          </div>
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

export function DistributionDestination({
  destination,
  feedUrl,
  value,
  disabled,
  canSave,
  open,
  onOpenChange,
  onChange,
  onSave,
  onReload,
  onOpenLink,
  feedback,
}: {
  destination: Destination;
  feedUrl: string;
  value: DistributionDraft;
  disabled: boolean;
  canSave: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (value: DistributionDraft) => void;
  onSave: () => void;
  onReload: () => void;
  onOpenLink?: (url: string) => void;
  feedback?: TaskFeedback;
}) {
  const { id, name, record } = destination;
  const linkRef = useRef<HTMLInputElement>(null);
  const [linkError, setLinkError] = useState("");

  const save = () => {
    const address = linkRef.current?.value.trim();
    let valid = true;

    if (address) {
      try {
        const url = new URL(address);
        valid = url.protocol === "https:" && !url.username && !url.password;
      } catch {
        valid = false;
      }
    }

    if (!valid || (!address && value.status === "listed")) {
      setLinkError(
        !address
          ? "Add the listening link before marking the show as listed."
          : "Enter a full HTTPS listening link, or leave it empty.",
      );
      linkRef.current?.focus();

      return;
    }

    setLinkError("");
    onSave();
  };

  const Icon = providerIcons[id];

  const dirty =
    value.status !== record.status ||
    (value.listingUrl ?? "") !== record.listingUrl ||
    (value.notes ?? "") !== record.notes;

  function renderProgressForm() {
    return (
      <div className="podstead-progress-form">
        <div className="podstead-fields">
          <label>
            Status
            <select
              value={value.status}
              disabled={disabled || !canSave}
              onChange={(e) =>
                onChange({
                  ...value,
                  status: Schema.decodeUnknownSync(DistributionInput.fields.status)(e.target.value),
                })
              }
            >
              {Object.entries(statuses).map(([status, label]) => (
                <option key={status} value={status}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {record.updatedAt && (
            <Text variant="secondary">
              {record.source === "api" ? "Platform-reported." : "Self-reported."}
            </Text>
          )}
          <Input
            label="Listening link"
            ref={linkRef}
            error={linkError || undefined}
            aria-invalid={!!linkError}
            type="url"
            placeholder="https://…"
            value={value.listingUrl ?? ""}
            disabled={disabled}
            readOnly={!canSave}
            maxLength={2048}
            onChange={(e) => {
              setLinkError("");
              onChange({ ...value, listingUrl: e.target.value });
            }}
          />
          <Textarea
            label="Notes"
            value={value.notes ?? ""}
            disabled={disabled}
            readOnly={!canSave}
            maxLength={2000}
            onChange={(e) => onChange({ ...value, notes: e.target.value })}
          />
        </div>
        <TaskActions
          feedback={feedback}
          primary={
            canSave
              ? { label: "Save progress", disabled: disabled || !dirty, onAction: save }
              : undefined
          }
          supporting={[
            {
              label: "Reload",
              variant: "ghost",
              disabled,
              onAction: () => {
                setLinkError("");
                onReload();
              },
            },
          ]}
        />
        {canSave && dirty && <Text variant="secondary">Reload discards your edits.</Text>}
      </div>
    );
  }

  return (
    <DisclosureRow
      title={name}
      leading={<Icon size={24} />}
      open={open}
      onOpenChange={onOpenChange}
      summary={
        <span className="podstead-row-status">
          <StatusBadge status={statuses[record.status]} tone={statusTones[record.status]} />
          {dirty && (
            <Text variant="secondary" as="span">
              Unsaved
            </Text>
          )}
        </span>
      }
    >
      {record.feedUrl && record.feedUrl !== feedUrl && (
        <Banner
          variant="alert"
          role="alert"
          description="Your feed changed. Update it on this platform."
        />
      )}
      {record.lastError && <Banner variant="error" role="alert" description={record.lastError} />}
      <ActionBar>
        <ExternalLink url={destination.submitUrl} onOpen={onOpenLink} variant="secondary">
          Open {name}
        </ExternalLink>
        <ExternalLink url={destination.helpUrl} onOpen={onOpenLink}>
          Setup help
        </ExternalLink>
        {record.listingUrl && (
          <ExternalLink url={record.listingUrl} onOpen={onOpenLink}>
            View listing
          </ExternalLink>
        )}
      </ActionBar>
      {renderProgressForm()}
    </DisclosureRow>
  );
}
