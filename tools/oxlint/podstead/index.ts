import { defineRule, eslintCompatPlugin } from "@oxlint/plugins";

const noCommentsRule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow source comments, including JSDoc and lint suppression directives.",
    },
    messages: {
      comment:
        "Remove this comment. Use clear names, types and focused functions; put explanations in documentation.",
    },
  },
  createOnce(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.type === "Shebang") {
            continue;
          }

          context.report({ loc: comment.loc, messageId: "comment" });
        }
      },
    };
  },
});

export default eslintCompatPlugin({
  meta: { name: "podstead" },
  rules: { "no-comments": noCommentsRule },
});
