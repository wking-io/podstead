console.error(
  "The manual Wrangler production wizard is retired. Use npm run infra:validate, npm run infra:plan and npm run deploy with installation.local.json. See docs/install.md for adoption.",
);

process.exitCode = 1;
