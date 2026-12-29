# Agent Compatibility

last_verified: 2026-12-30

Use this file when reviewing whether this package is shaped correctly for the runtime that actually loads it. This is about packaging and agent behavior, not Seedance model capability.

## Runtime: Somnia Studio agents-cli (DeepSeek Harness `sdk` profile)

This package is loaded by `@deepseek-ai/dsh` v0.1.2-alpha.2 through its `skill-filesystem` provider, pointed at `tapcanvas/apps/agents-cli/skills` via `DSH_BUNDLED_SKILL_DIR` (see `harness/tapcanvas.patch.yml`). The rules below are that provider's real discovery behavior.

### Discovery rules

| Rule | Behavior |
|---|---|
| Scanned shape | Only `<skills root>/<name>/SKILL.md` or a flat `<skills root>/<name>.md`. **Discovery is not recursive**: nested `**/SKILL.md` files are deliberately ignored. |
| `name` grammar | `/^[a-z0-9]+(?:-[a-z0-9]+)*$/` (lowercase kebab-case). Any other spelling drops the skill with a warning. |
| Required frontmatter | `name` (nonempty string) and `description` (nonempty string). |
| Optional frontmatter | `whenToUse`, `metadata` (object), `disable-model-invocation`, `user-invocable` (strict booleans). |
| Rejected legacy keys | `disableModelInvocation`, `modelInvocable`, `userInvocable` drop the whole skill. Use the hyphenated forms. |
| Duplicate names | Higher-ranked root wins; the lower one is ignored with a warning. |
| Other frontmatter keys | Ignored by the loader. `license`, `tags`, `knowledge-role`, `knowledge-domains`, `related-skills` are documentation only. |
| Resource addressing | The loader tells the model the skill's base directory and instructs it to resolve relative paths against it. **It does not parse `[ref:]` / `[skill:]` tokens**; the root `SKILL.md` carries the token legend. |

### What this means for this package

| Expectation | Location | Status |
|---|---|---|
| Root skill metadata and routing | `SKILL.md` | Discovered as `seedance-20`. |
| Internal sub-skills (28) | `skills/*/SKILL.md` | **Not discovered** (nested). Reachable only by `read_file` through the root token legend. Their frontmatter is inert but kept valid. |
| Reference library | `references/*.md`, `references/vocab/*.md` | Reached by `read_file`; paths are relative to the package root. |
| awesome-seedance domain packs (12) | Sibling top-level skills (`skills/seedance-prompt-library`, 11 genre packs) | Discovered as their own catalog entries; load via the Skill tool. |
| Scripts / assets / evals / CI / installer | — | **Not present.** This package ships no `scripts/`, `assets/`, `evals/`, `.github/`, or `agents/installer`; the agents bridge does not expose `exec_command`, so nothing here is meant to be executed. |

### Compatibility rules

- Keep every active `description` in third-person activation wording so the model can match it from the catalog.
- Keep the root `SKILL.md` as the routing entry. Route to sub-skills and references instead of copying long tables into the root.
- Every `[ref:X]` in any file must resolve to an existing `references/X.md`; every `[skill:X]` must resolve to an existing `skills/X/SKILL.md` or a top-level catalog skill.
- Sub-skills address the reference library from `skills/<name>/`, so a bare relative path must climb two levels; prefer the `[ref:X]` token, which is always root-relative.
- Keep volatile external-platform facts in dated references (`api-status.md`, `source-registry.md`, `model-name-map.md`) and treat them as background only; the Muse pool catalog is the execution truth.
- Do not store API keys, account cookies, or private prompt corpora in the skill package.

## Do Not Claim

- Do not claim this package installs into Codex, Claude Code, Cursor, OpenClaw, Hermes, Trae, Qwen Code, or any other client; those install paths were upstream-repository artifacts and are not shipped here.
- Do not claim any client honors metadata fields beyond `name` and `description`.
- Do not claim this package provides a live Seedance API wrapper. It is an agent-skill workflow and reference package.
- Do not claim that an agent has hidden cross-session memory of a sequence project. Use the Project State Capsule to restore story goal, final outcome, accepted clips, scene map and current scene, current actual state, open motion, completed beats, next clip job, continuity locks, allowed changes, reserved future beats, extension depth, and unresolved uncertainties.
