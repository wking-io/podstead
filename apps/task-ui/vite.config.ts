import { defineConfig } from "vite";

export default defineConfig({
  root: "apps/task-ui",
  base: "/task/",
  build: {
    outDir: "../../public/task",
    emptyOutDir: true,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: { codeSplitting: false },
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") {
          warn(warning);
        }
      },
    },
  },
});
