# Prepare and review a task

Use a fresh directory outside the task store for each draft. `init` never opens a task or holds the workspace lock while waiting for input. Give it a directory name for a guided walkthrough.

```sh
center init first-draft
```

Choose a template, supply a task ID and optionally replace the goal. Review the proposed task and skill on screen. Type `DRAFT` to write `task.json` and `skill-1.json`. Any other answer cancels. The parent directory must already exist. If a write fails, discard the incomplete draft and retry in a new directory.

| Template | Scope | Required check |
|---|---|---|
| `research` | Research brief from supplied notes | Cite a note for each claim |
| `review` | Review one code change | Locate each finding in the diff |
| `memo` | Compare two personal options | Record one tradeoff per option |
| `experiment` | Design one product experiment | Define a measurable stop rule |

All four use local route labels, a zero-cent estimate and a single proposed `supplied/read` permission. Every read requires a separate approval. No spend is granted.

For a reproducible draft, use either form below. The JSON input accepts `template` and `id`, plus optional `goal` and `budget_cents`. A budget alone never enables spend.

```sh
center init --template research notes brief-draft
center init --json schemas/v1/init.valid.json review-draft
```

To lock a requirement to a particular draft or source, method and expected value, add [required tests](proof.md#require-a-specific-test) to the task draft. Finalize skill and requirement order first. If you use `repeat`, define tests again before creating the new task. Only requirement labels carry over.

## Review before opening

```sh
center validate brief-draft/task.json brief-draft/skill-1.json
```

Review the goal, routes, exact task grants, gates, skill permissions, cost floor and checks in both files. Add any further skill files to the same validation command. Once you accept that exact scope, open the task explicitly.

```sh
center new brief-draft/task.json brief-draft/skill-1.json
center inspect notes
```

The task stores its own copy of each selected pack. Replacing or deleting a draft never changes an open task. Versioned packs use the optional `metadata` object in the [example skill](../schemas/v1/skill.valid.json). It records a version label, audience, input types, named output-to-test links, maximum expected cost and a local source note. When present, metadata.max_cost_cents caps each request. Center also enforces the skill's `cost_estimate_cents` floor, the request ceiling, task budget and permissions.

`validate` exits 1 for structural errors such as missing routes, unknown permission names, repeated skill IDs, duplicate JSON keys, dangling check links or an estimate above the pack maximum. It exits 0 for structurally valid input and prints a separate warning per issue. Review each warning before opening the task.

| Warning | What to review |
|---|---|
| `permission_missing` | A specific tool and permission pair lacks a task grant |
| `spend_missing` | A positive minimum requires spend on that tool in both places |
| `estimate_above_cap` | The declared maximum, or legacy estimate, exceeds the task budget |
| `zero_cost_spend` | The declared maximum, or legacy estimate, is zero but the skill requests spend |
| `duplicate_identifier`, `duplicate_gate`, `duplicate_grant`, `duplicate_test` | Repeated identifiers or labels may obscure the intended scope |
| `unreferenced_output` | No named check references this output, numbered from one |

A warning about a missing permission may be intentional. Remove unnecessary requests or leave the action unavailable. The validator never widens permissions.

## Compare or import

```sh
center pack diff schemas/v1/skill.valid.json examples/skill.json
center pack import examples/skill.json imported
```

The diff emits JSON with both names and version labels (`null` for legacy packs) and sorted `added` and `removed` lists. These lists compare every tool and permission pair the packs request. A task can further restrict those pairs.

Import reads one selected regular local JSON file up to 1 MiB. It takes only `name` and `purpose` (or `description`), ignores scripts and URLs, and rejects duplicate keys even inside ignored objects. Treat the copied text as untrusted. The resulting `skill-draft.json` has empty tools, permissions and tests, so `new` rejects it. Review the description and define those fields locally before validation. No remote file, script or tool is invoked.

## Repeat a workflow

```sh
center repeat notes next_notes repeat-draft
```

The draft retains only the skill names, acceptance labels and test labels. Review them for private text. It resets the budget to zero, clears all task grants, uses local route labels and supplies placeholder scope. It carries no history, evidence, outstanding costs or approvals. Each fresh skill requests only a gated read, which stays unavailable until you grant it explicitly in the task. Review all numbered skill files before using `new`.

## Editor schemas and checks

Associate your draft files with [init](../schemas/v1/init.schema.json), [task](../schemas/v1/task.schema.json) or [skill](../schemas/v1/skill.schema.json) in your editor settings. Matching valid and invalid fixtures are in [schemas/v1](../schemas/v1/). The schemas help with shape and spelling. The CLI checks byte limits, raw duplicate keys, cross-references and policy interactions. Run `python3 tests/intake.py` after building both release binaries to exercise both directions on synthetic stores.
