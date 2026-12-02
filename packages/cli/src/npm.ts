import spawn from "cross-spawn";

export function runNpm(directory: string, args: Array<string>) {
  return new Promise<{ stdout: string; stderr: string }>((accept, reject) => {
    const child = spawn("npm", args, {
      cwd: directory,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, npm_config_fund: "false" },
    });

    const output = { stdout: "", stderr: "" };
    let bytes = 0;
    let failure: Error | undefined;

    for (const stream of ["stdout", "stderr"] as const) {
      child[stream]?.setEncoding("utf8");
      child[stream]?.on("data", (chunk: string) => {
        bytes += Buffer.byteLength(chunk);

        if (bytes > 4 * 1024 * 1024) {
          failure ??= new Error("npm output exceeded 4 MiB.");
          child.kill();
        } else {
          output[stream] += chunk;
        }
      });
    }

    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (failure) {
        reject(failure);
      } else if (code !== 0) {
        reject(new Error(`npm exited with ${signal ?? code}.\n${output.stdout}${output.stderr}`));
      } else {
        accept(output);
      }
    });
  });
}
