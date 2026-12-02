if (process.argv.includes("--local")) {
  const [major, minor] = process.versions.node.split(".").map(Number);

  if (!((major === 24 && minor >= 22) || (major === 26 && minor >= 12))) {
    console.error("Local development requires Node.js 24.22+ (24.x) or 26.12+ (26.x).");
    process.exitCode = 1;
  } else {
    console.log(
      "Local development uses loopback authentication. Run npm run types && npm run build, then npm run dev. Create scoped credentials with podstead grant create. Deploy the remote server to use it from other devices.",
    );
  }
} else {
  await import("./install-alchemy.mjs");
}
