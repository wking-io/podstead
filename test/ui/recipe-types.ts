import type { ComponentProps } from "react";
import type { DistributionRecipeProps } from "../../packages/ui/src/recipes";
import type { TaskActions } from "../../packages/ui/src/composition";

const loading: DistributionRecipeProps = { slug: "example", state: { kind: "loading" } };

// @ts-expect-error Ready recipes cannot omit their report, drafts or actions.
const incomplete: DistributionRecipeProps = { slug: "example", state: { kind: "ready" } };

// @ts-expect-error A recipe cannot accept an arbitrary child tree.
const customMarkup: DistributionRecipeProps = { ...loading, children: "custom" };

type Actions = ComponentProps<typeof TaskActions>;

const support = { label: "Reload", onAction() {}, variant: "ghost" as const };

// @ts-expect-error Supporting actions cannot masquerade as primary decisions.
const secondPrimary: Actions = { supporting: [{ ...support, variant: "primary" }] };

// @ts-expect-error This action group has a deliberate maximum of two supporting actions.
const tooMany: Actions = { supporting: [support, support, support] };

void [incomplete, customMarkup, secondPrimary, tooMany];
