# Lot Logic (MMAV)

Next.js application for Lot Logic dealer evaluation and Deal Pipeline. The repository also hosts Mindful Inventory Operations, partner workflows and Motor Match.

- [AGENTS.md](AGENTS.md) covers branch isolation and validation for repository changes.
- [AGENTIC_DEVELOPMENT.md](docs/AGENTIC_DEVELOPMENT.md) maps the architecture, commands, testing strategy and release workflow.
- [LOT_LOGIC_INTELLIGENCE_SPEC.md](LOT_LOGIC_INTELLIGENCE_SPEC.md) describes the shared intelligence layer.
- [Stripe test preview setup](docs/stripe-test-preview-setup.md) covers isolated billing checks.

Use Node 24 to match GitHub Actions. Work in an isolated checkout and install the lockfile with `npm ci`. Use a verified local or development Supabase environment for authenticated flows. The inventory scripts under `scripts/` assume a local Supabase stack and Bash. Review the testing guide before running development or build commands because their lifecycle hooks can modify tracked source.
