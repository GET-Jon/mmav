<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Working on Lot Logic

- Use an isolated branch from the agreed base. Record the base SHA, product area, and acceptance criteria. Keep experimental branches and existing preview PRs independent. Only the product owner can authorize a merge into, or push to, `main` or a production release.
- Keep changes scoped. Preserve existing routes, saved evaluations, usage/billing semantics, and company and partner access unless the task explicitly changes them. Treat product specifications as intent and verify behavior in the target branch.
- Follow existing boundaries in `app/`, `components/`, `lib/`, and `supabase/migrations/`. Prefer the existing pure domain functions and regression runners. Keep provider credentials and privileged database clients server-side. Check role and company scope around privileged writes.
- Use synthetic or explicitly approved sanitized fixtures. The repository is public. Keep dealer records, raw exports, provider payloads with restricted terms, logs with identifiers, and all credentials outside Git. Never write to production data or run migrations against production from an agent task.
- Default to deterministic checks using fixture inputs. Live provider calls, shared preview database writes, and Netlify previews require a specific validation purpose and an agreed environment and budget. Preview URLs alone do not establish isolation. Avoid a preview for documentation-only work.
- Run builds in a clean disposable checkout. `predev` and `prebuild` can rewrite tracked source. Inspect and report source changes from those hooks. Escalate unexpected drift for review before committing.
- In the handoff, list changed files, baseline and candidate SHAs, checks actually run, failures and untested scenarios, and preview or provider cost if incurred. Have an independent reviewer verify behavior and validation evidence before release approval.

See [AGENTIC_DEVELOPMENT.md](docs/AGENTIC_DEVELOPMENT.md) for the architecture, testing strategy, and release workflow.
