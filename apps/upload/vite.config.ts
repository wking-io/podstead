import { defineConfig } from "vite";

export default defineConfig({
  root: "apps/upload",
  base: "/upload/",
  build: {
    outDir: "../../public/upload",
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
