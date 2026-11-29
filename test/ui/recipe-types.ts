import type { ComponentProps } from "react";
import type { DistributionRecipeProps } from "../../packages/ui/src/recipes";
import type { TaskActions } from "../../packages/ui/src/composition";

type IsAssignable<From, To> = [From] extends [To] ? true : false;

type AssertFalse<Value extends false> = Value;

type Actions = ComponentProps<typeof TaskActions>;

type Support = { label: string; onAction: () => void; variant: "ghost" };

export const loading: DistributionRecipeProps = { slug: "example", state: { kind: "loading" } };

export type IncompleteReadyState = AssertFalse<
  IsAssignable<{ slug: string; state: { kind: "ready" } }, DistributionRecipeProps>
>;

export type CustomMarkup = AssertFalse<
  "children" extends keyof DistributionRecipeProps ? true : false
>;

export type SecondPrimaryAction = AssertFalse<
  IsAssignable<
    { supporting: [{ label: string; onAction: () => void; variant: "primary" }] },
    Actions
  >
>;

export type TooManySupportingActions = AssertFalse<
  IsAssignable<{ supporting: [Support, Support, Support] }, Actions>
>;
