import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@cloudflare/kumo/components/button";
import { Input } from "@cloudflare/kumo/components/input";
import { Text } from "@cloudflare/kumo/components/text";
import {
  DisclosureRow,
  ErrorState,
  RangeField,
  ResourceHeader,
  Section,
  StatusBadge,
  TaskActions,
  TaskFrame,
} from "../packages/ui/src/composition";
import type { TaskFeedback } from "../packages/ui/src/task-action";
import { exportPng, loadWordmark, presets, render, textMask } from "./engine";
import type { Effect, Palette } from "./engine";
import { initialEditor, transitionEditor } from "./lifecycle";
import type { EditorEvent, EditorWorkflow } from "./lifecycle";
import "../packages/ui/src/style.css";

const initialPalette: Palette = { ink: "#ffffff", paper: "#080808", transparent: false };

const deformationParameters = [
  "stretch",
  "ripple",
  "frequency",
  "phase",
  "echoes",
  "height",
] as const;

function regionValue(value: string): Effect["region"] {
  const regions = ["both", "left", "right", "whole"] as const;
  const region = regions.find((item) => item === value);

  if (!region) {
    throw new Error("Unknown effect region");
  }

  return region;
}

function exportFeedback(job: EditorWorkflow["exportJob"]): TaskFeedback | undefined {
  switch (job.status) {
    case "idle":
      return;
    case "preparing":
      return { kind: "pending", message: "Preparing PNG…" };
    case "ready":
      return { kind: "notice", tone: "success", message: "PNG ready." };
    case "failed":
      return { kind: "error", message: job.message };
  }
}

function App() {
  const [effect, setEffect] = useState<Effect>({ ...presets.Elastic });
  const [palette, setPalette] = useState<Palette>(initialPalette);
  const [workflow, setWorkflow] = useState(initialEditor);
  const current = useRef(workflow);
  const wordmark = workflow.wordmark.status === "ready" ? workflow.wordmark.value : null;
  const [source, setSource] = useState("wordmark");
  const [text, setText] = useState("PODSTEAD");
  const font = workflow.font.value;
  const [tracking, setTracking] = useState(0);
  const [original, setOriginal] = useState(false);
  const [detail, setDetail] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportWidth, setExportWidth] = useState(2400);
  const busy = workflow.exportJob.status === "preparing";
  const fontBusy = workflow.font.status === "loading";
  const fontError = workflow.font.status === "failed" ? workflow.font.message : "";

  const loadError =
    workflow.preview.status === "failed"
      ? workflow.preview.message
      : workflow.wordmark.status === "failed"
        ? workflow.wordmark.message
        : "";

  const feedback = exportFeedback(workflow.exportJob);
  const canvas = useRef<HTMLCanvasElement>(null);

  function send(event: EditorEvent) {
    current.current = transitionEditor(current.current, event);
    setWorkflow(current.current);
  }

  const load = () => {
    const attempt = current.current.wordmark.attempt + 1;
    send({ type: "wordmark-requested", attempt });
    loadWordmark()
      .then((value) => send({ type: "wordmark-loaded", attempt, value }))
      .catch(() =>
        send({
          type: "wordmark-failed",
          attempt,
          message: "The supplied wordmark could not load. Reload it to try again.",
        }),
      );
  };

  useEffect(load, []);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");

    const update = () =>
      document.documentElement.setAttribute("data-mode", media.matches ? "dark" : "light");

    update();
    media.addEventListener("change", update);

    return () => media.removeEventListener("change", update);
  }, []);

  const mask = useMemo(() => {
    if (source === "wordmark") {
      return wordmark;
    }

    if (!text.trim()) {
      return null;
    }

    return textMask(
      text,
      source === "custom" && font ? `"${font.family}"` : "Arial, sans-serif",
      tracking,
    );
  }, [source, wordmark, text, font, tracking]);

  const shownEffect = useMemo(
    () => (original ? { ...effect, stretch: 0, ripple: 0, echoes: 0 } : effect),
    [original, effect],
  );

  const selectedPreset = Object.entries(presets).find(([, preset]) =>
    deformationParameters.every((parameter) => preset[parameter] === effect[parameter]),
  )?.[0];

  useEffect(() => {
    if (canvas.current) {
      canvas.current.dataset.ready = "false";
    }

    send({ type: "preview-waiting" });

    const frame = requestAnimationFrame(() => {
      if (!canvas.current) {
        return;
      }

      try {
        render(canvas.current, mask, shownEffect, palette);
        canvas.current.dataset.ready = mask ? "true" : "false";
        send({ type: "preview-ready" });
      } catch (error) {
        send({
          type: "preview-failed",
          message:
            error instanceof Error
              ? error.message
              : "The preview could not render. Reload to try again.",
        });
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [mask, shownEffect, palette]);

  function change<K extends keyof Effect>(key: K, value: Effect[K]) {
    setOriginal(false);
    send({ type: "edited" });
    setEffect((previous) => ({ ...previous, [key]: value }));
  }

  async function upload(file?: File) {
    if (!file || current.current.font.status === "loading") {
      return;
    }

    send({ type: "font-requested" });

    try {
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("Choose a font file smaller than 10 MB.");
      }

      if (!/\.(otf|ttf|woff2?)$/i.test(file.name)) {
        throw new Error("Choose an OTF, TTF, WOFF, or WOFF2 font file.");
      }

      const next = new FontFace(`UploadedType${Date.now()}`, await file.arrayBuffer(), {
        weight: "900",
      });

      await next.load();
      document.fonts.add(next);

      const previous = current.current.font.value;

      if (previous) {
        document.fonts.delete(previous.face);
      }

      send({
        type: "font-loaded",
        value: { face: next, family: next.family, name: file.name.replace(/\.[^.]+$/, "") },
      });
      setSource("custom");
    } catch (error) {
      send({
        type: "font-failed",
        message:
          error instanceof Error && /Choose/.test(error.message)
            ? error.message
            : "That font could not load. Choose a valid OTF, TTF, WOFF, or WOFF2 file.",
      });
    }
  }

  async function download() {
    if (!mask || current.current.exportJob.status === "preparing") {
      return;
    }

    send({ type: "export-requested" });

    try {
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });
      await exportPng(
        mask,
        shownEffect,
        palette,
        exportWidth,
        source === "wordmark" ? "PODSTEAD" : text,
      );
      send({ type: "export-ready" });
    } catch (error) {
      send({
        type: "export-failed",
        message: error instanceof Error ? error.message : "Export failed. Try a smaller size.",
      });
    }
  }

  function renderLoadState() {
    return (
      <>
        {loadError && (
          <div className="r2cast-fields">
            <ErrorState message={loadError} />
            <Button
              variant="secondary"
              onClick={() => {
                load();
              }}
            >
              Reload wordmark
            </Button>
          </div>
        )}
        {!mask && !loadError && (
          <Text variant="secondary">
            {source === "wordmark" ? "Loading wordmark…" : "Enter some text to see the effect."}
          </Text>
        )}
      </>
    );
  }

  function renderPreview() {
    return (
      <Section
        title="Preview"
        action={
          <Button variant="ghost" aria-pressed={original} onClick={() => setOriginal(!original)}>
            {original ? "Show effect" : "Show original"}
          </Button>
        }
      >
        <canvas
          ref={canvas}
          width={1200}
          height={600}
          className="r2cast-effect-preview"
          role="img"
          aria-label={`${source === "wordmark" ? "PODSTEAD" : text || "Empty text"} ${original ? "original" : "elastic type"} preview`}
        />
        {renderLoadState()}
        <div className="r2cast-effect-toolbar">
          <Text variant="secondary">
            {
              {
                wordmark: "Die Grotesk · supplied wordmark",
                custom: font?.name,
                system: "Arial · editable preview",
              }[source]
            }
          </Text>
          <StatusBadge status={original ? "Original" : selectedPreset || "Custom"} />
        </div>
        <TaskActions
          primary={{
            label: busy ? "Preparing PNG…" : "Download PNG",
            onAction: () => void download(),
            disabled: !mask || busy,
          }}
          supporting={[
            {
              label: "Reset effect",
              variant: "ghost",
              onAction: () => {
                setEffect({ ...presets.Elastic });
                setOriginal(false);
                send({ type: "edited" });
              },
            },
          ]}
          feedback={feedback}
        />
      </Section>
    );
  }

  function renderTextControls() {
    return (
      <DisclosureRow title="Text and font" open={typeOpen} onOpenChange={setTypeOpen}>
        <div className="r2cast-input-field">
          <label htmlFor="type-source">Source</label>
          <select
            id="type-source"
            value={source}
            onChange={(event) => setSource(event.target.value)}
          >
            <option value="wordmark">Supplied PODSTEAD wordmark</option>
            <option value="system">Editable text · Arial</option>
            {font && <option value="custom">{font.name}</option>}
          </select>
        </div>
        <Input
          label="Text"
          value={source === "wordmark" ? "PODSTEAD" : text}
          readOnly={source === "wordmark"}
          maxLength={40}
          onChange={(event) => setText(event.target.value)}
        />
        <Text variant="secondary">
          Load your Die Grotesk font file to use different words in that font. Fonts stay in this
          browser tab.
        </Text>
        <label>
          {fontBusy ? "Loading font…" : "Load font"}
          <input
            className="r2cast-effect-file"
            type="file"
            accept=".otf,.ttf,.woff,.woff2"
            disabled={fontBusy}
            onChange={(event) => {
              void upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
        {fontError && <ErrorState message={fontError} />}
        {source !== "wordmark" && (
          <RangeField
            label="Letter spacing"
            value={tracking}
            min={-5}
            max={25}
            unit="%"
            onChange={setTracking}
          />
        )}
      </DisclosureRow>
    );
  }

  return (
    <TaskFrame>
      <ResourceHeader application="PODSTEAD" subtitle="Type tools" title="Elastic type" />
      {renderPreview()}

      <Section title="Shape">
        <div className="r2cast-effect-presets" role="group" aria-label="Effect presets">
          {Object.entries(presets).map(([name, preset]) => (
            <Button
              key={name}
              variant="secondary"
              aria-pressed={!original && selectedPreset === name}
              onClick={() => {
                setEffect({
                  ...preset,
                  region: effect.region,
                  reach: effect.reach,
                  falloff: effect.falloff,
                });
                setOriginal(false);
                send({ type: "edited" });
              }}
            >
              {name}
            </Button>
          ))}
        </div>
        <div className="r2cast-effect-controls">
          <div className="r2cast-input-field">
            <label htmlFor="effect-region">Apply to</label>
            <select
              id="effect-region"
              value={effect.region}
              onChange={(event) => change("region", regionValue(event.target.value))}
            >
              <option value="both">Both ends</option>
              <option value="left">Left end</option>
              <option value="right">Right end</option>
              <option value="whole">Whole word</option>
            </select>
          </div>
          {effect.region !== "whole" && (
            <RangeField
              label="End reach"
              value={effect.reach}
              min={5}
              max={40}
              unit="%"
              onChange={(value) => change("reach", value)}
            />
          )}
          <RangeField
            label="Stretch"
            value={effect.stretch}
            unit="%"
            onChange={(value) => change("stretch", value)}
          />
          <RangeField
            label="Ripple"
            value={effect.ripple}
            unit="%"
            onChange={(value) => change("ripple", value)}
          />
          <RangeField
            label="Wave count"
            value={effect.frequency}
            min={3}
            max={32}
            onChange={(value) => change("frequency", value)}
          />
          <RangeField
            label="Echoes"
            value={effect.echoes}
            unit="%"
            onChange={(value) => change("echoes", value)}
          />
        </div>
      </Section>

      <div className="r2cast-effect-options">
        <DisclosureRow title="Fine tuning" open={detail} onOpenChange={setDetail}>
          <div className="r2cast-effect-controls">
            {effect.region !== "whole" && (
              <RangeField
                label="Falloff"
                value={effect.falloff}
                min={1}
                max={4}
                step={0.25}
                onChange={(value) => change("falloff", value)}
              />
            )}
            <RangeField
              label="Wave position"
              value={effect.phase}
              max={360}
              unit="°"
              onChange={(value) => change("phase", value)}
            />
            <RangeField
              label="Letter height"
              value={effect.height}
              min={15}
              max={48}
              unit="%"
              onChange={(value) => change("height", value)}
            />
          </div>
        </DisclosureRow>
        {renderTextControls()}
        <DisclosureRow title="Color and export" open={exportOpen} onOpenChange={setExportOpen}>
          <div className="r2cast-effect-controls">
            <label className="r2cast-effect-color">
              Ink
              <input
                type="color"
                value={palette.ink}
                onChange={(event) => setPalette({ ...palette, ink: event.target.value })}
              />
            </label>
            <label className="r2cast-effect-color">
              Background
              <input
                type="color"
                value={palette.paper}
                disabled={palette.transparent}
                onChange={(event) => setPalette({ ...palette, paper: event.target.value })}
              />
            </label>
          </div>
          <div className="r2cast-actions">
            <Button
              variant="secondary"
              onClick={() => setPalette({ ink: "#ffffff", paper: "#080808", transparent: false })}
            >
              White on black
            </Button>
            <Button
              variant="secondary"
              onClick={() => setPalette({ ink: "#080808", paper: "#d63b00", transparent: false })}
            >
              Black on orange
            </Button>
            <Button
              variant="ghost"
              onClick={() => setPalette({ ...palette, ink: palette.paper, paper: palette.ink })}
            >
              Swap colors
            </Button>
          </div>
          <label>
            <input
              type="checkbox"
              checked={palette.transparent}
              onChange={(event) => setPalette({ ...palette, transparent: event.target.checked })}
            />
            Transparent background
          </label>
          <div className="r2cast-input-field">
            <label htmlFor="png-size">PNG size</label>
            <select
              id="png-size"
              value={exportWidth}
              onChange={(event) => setExportWidth(Number(event.target.value))}
            >
              <option value={1200}>1200 × 600</option>
              <option value={2400}>2400 × 1200</option>
              <option value={3600}>3600 × 1800</option>
            </select>
          </div>
        </DisclosureRow>
      </div>
    </TaskFrame>
  );
}

const root = document.getElementById("root");

if (!root) {
  throw new Error("Artwork root is missing.");
}

createRoot(root).render(<App />);
