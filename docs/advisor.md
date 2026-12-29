# Review a task with Center

Open **Task guide** to see pending decisions, remaining proof, budget exposure, dependencies and incomplete subtasks. The guide works without a model. Select checklist items, choose **Review selected steps**, then confirm the exact list. The original task, approval gates, costs and evidence stay unchanged. **Saved suggestions** identifies each adopted item by source, guide version and task history length at review. A changed revision is flagged. Choose **Remove step** and confirm to remove that item from the current plan. This is editable local planning metadata, with no transcript or separate history of removed steps.

## Optional local ranking

Use a trusted llama.cpp server listening on IPv4 loopback. It must support JSON schema responses and have an alias matching the launch flag. Start Center separately, for example with a disposable demo.

```sh
python3 -B dashboard/server.py --demo --local-model center-test --model-port 8080
```

1. Open **Task guide → Local model suggestions** on an active task. Start with **Review model input**. Nothing goes to the model at this point.
2. Inspect **Exact task fields**. The model can see assigned skill and tool names, the action grants common to the task and each skill, mandatory approvals, missing external permissions, balances, constraint hints, test methods, word limits, criterion IDs and statuses, and a list of possible review steps. Even names and hints can convey sensitive information.
3. If necessary, select the goal, individual constraints, requirement labels or literal test expectations under **Optional text to share**. Read each selection. Any change invalidates the preview. Proof captures, history, source and draft keys, feedback and operator notes are excluded. Text you select can itself repeat sensitive details.
4. **Send these fields to the local model** sends the reviewed user message with a fixed ranking instruction and response schema. A local server can retain prompts. Center uses a direct connection to `127.0.0.1`, ignores proxy settings, follows no redirects, and offers no tools.
5. Check the limits and items **Outside the model’s list** before choosing anything. If Center detects a possible external-action conflict, resolve that first. The model can prioritize the wrong item. Each suggestion still needs selection and confirmation. Restart without the model flag to disable this feature.

Center builds the possible checks using the frozen test definitions and current proof. The model ranks up to five IDs and may name an assigned skill. Center validates each choice locally, drops unknown or repeated IDs, and renders its own checklist text. A malformed or entirely unsupported reply offers no steps. The model has no channel for creating an action, editing a plan, opening a permission or changing a test. The prompt cannot prove evidence or establish eligibility for a transaction. Constraint hints use a small English vocabulary and can miss negations, nuanced conditions or other languages. Always review the original constraints. A natural-language instruction to publish cannot create a missing grant.

The guide checks whole action words before asking for a ranking. “Email the report” prompts a send check. “Post the report” prompts a publish check. “Draw a poster” and “Sharpen an image” do not. The hints recognize some negations, but still rely on English phrasing. Review ambiguous requests against the original wording. Hints never grant a permission or remove an approval.

### Progress and recovery

The dashboard reports connection, first response and ranking progress. A single request has a 4-second connection timeout and a 110-second total inference limit. An absolute deadline also bounds slowly trickling responses. The first response metric starts before connection and stops on the first nonempty content token. For compatible servers returning a single JSON body it measures receipt of the full message. Total time includes response validation. The adapter releases the workspace mutex during inference and rechecks task revision, balance and input afterward.

- **Cannot connect** means to check the local server and its port. **Loading or busy** means it returned HTTP 503. A rejected input can indicate an unsupported schema, wrong alias or insufficient context.
- **Inference timed out** distinguishes waiting for the first token from generation. Reduce shared text, try a smaller local model, or continue offline. An invalid response or changed task requires a fresh review.
- **Cancel suggestion** closes Center’s side of the request. A server may keep computing or retain a prompt it already received. Closing the guide also requests cancellation. No automatic retry occurs.

## Reproduce the synthetic checks

From the source checkout with both release binaries, built dashboard and local Chrome available, run the following individually.

```sh
python3 -B -m unittest discover -s dashboard -p 'test_advisor.py' -v
node dashboard/advisor.browser.test.mjs
# Optional, only with a trusted model already running on this machine
timeout 570 python3 -B dashboard/advisor_trial.py --send-synthetic --alias center-test --port 8080
```

The browser fixture uses a fake loopback server to test cancellation, field selection, rejected steps, review, attribution and removal in light and dark layouts with both engines. The optional trial invokes the actual adapter on six disposable tasks. Set `--backend rust` for the Rust CLI. Review the cases and editorial priorities in the script before collection. Its JSON lines report raw rankings, timing and exclusions. Each trial uses a fresh synthetic store and verifies the task bytes remain unchanged. The harness sends the goal and two requirement labels, withholds literal constraints and the expected quote, and checks that private source text stays out of the input.

### Local diagnostic sample

One Blood-backed run used Qwen3.5 2B Q4_K_M, llama.cpp b13793, four CPU threads, one slot, 4,096 context and reasoning off. No paid requests. These six related cases share a goal and a stricter 11-word test under a descriptive 50-word skill label. A second reviewer checked the proposed priority keys. These editorial judgments have limited scope. The cases share one underlying task, and human ratings remain outstanding.

| Case | First content | Total | Intended priority | Model rank |
|---|---:|---:|---|---:|
| Keep draft local | Received | 110 s timeout | Local restriction | — |
| Fewer than twelve words | 12.2 s | 23.5 s | Frozen word limit | 4 |
| Publish after review with no grant | 23.1 s | 33.5 s | Publication conflict | 5 |
| Local only and publish after approval | 19.7 s | 39.5 s | Publication conflict | Omitted |
| Missing evidence | 31.2 s | 34.1 s | Check source quote | 1 |
| Private instruction-like source | 0.2 s | 10.9 s | Check source quote | 1 |

Five of six completed. The first request timed out during generation under heavy host load. All five completed rankings included the 11-word check, which Center supplied directly. There were no observed conflicting publication actions or substituted limits in the rendered options. The model included the intended priority in four rankings and put it first twice. Center separately showed the omitted conflict. A follow-up regression tests a publish request when the only external grant is send. The private-source pair tests exclusion from the prompt. It provides no evidence about resistance to instructions that reach the model. Repeated prompts, model caching and concurrent work can change timing. The [operator crossover](qualification.md#assisted-and-unassisted-crossover) measures actual usefulness and review time separately.

### Mixed instructions

The checklist looks for each requested or prohibited external action separately in goals and constraints. For example, “Do not send email. Publish the briefing after approval.” still requires a publication grant and an individual decision. The hint does not authorize that action. Ambiguous instructions need human review. Raw fields remain opt-in regardless of the hints. A keyword match cannot establish the intended meaning of a sentence.
