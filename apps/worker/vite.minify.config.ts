import { mergeConfig } from "vite";
import type { ConfigEnv } from "vite";
import base from "./vite.config";

export default (env: ConfigEnv) => mergeConfig(base(env), { build: { minify: true } });
