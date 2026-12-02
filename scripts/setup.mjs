if (process.argv.includes("--local")) {
  console.log(
    "Local development uses loopback authentication. Run npm run build, then npm run dev. Create scoped credentials with podstead grant create. Deploy the remote server to use it from other devices.",
  );
} else {
  await import("./install-alchemy.mjs");
}
