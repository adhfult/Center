# Center dashboard

## Launch

Use Python 3.10+ on Linux. In the prepared workspace or unpacked dashboard kit for your Linux architecture, run the following from its root.

```bash
python3 -B dashboard/server.py --demo
```

Open [http://127.0.0.1:4317/](http://127.0.0.1:4317/). Use that numeric address because the adapter checks the exact host. Ctrl+C stops it and removes the temporary demo. Each launch creates a new workspace with synthetic costs, evidence and outcomes. All browser assets are served locally. No Node process, external provider, credit card or API key is needed at runtime.

For your own work, choose one command below. Both commands use the same store format. With no store flag Center uses `CENTER_DIR` or the current directory’s `.center`. After a restart, reload the browser so it connects to the new workspace.

```bash
python3 -B dashboard/server.py --store .center
python3 -B dashboard/server.py --store .center --backend rust
```

Use `--port 4318` for a separate instance or `--port 0` to choose a free port. Never forward this port or share the machine with untrusted processes. The browser is a trusted operator interface. Read the [security model](security.md) before using real data.

## Operate a task

| Screen | What to try |
|---|---|
| Overview | Open **Needs your attention** to see approvals, held funds, overruns or evidence that needs a fresh check. Select **Assigned skills** to see where they are used. Change the chart period or focus the chart and use the left and right arrows. |
| Today | Start with the oldest decision in the highest-priority category. Follow links to deadlines, at-risk work or proof reviews. |
| Projects | Follow milestones and dependencies to the tasks, model labels, outcomes and supporting evidence. |
| Budgets | Compare estimates with spending and holds. Review all members before confirming a permanent shared limit. |
| Knowledge | Keep a project fact with supporting material, verify it, supersede it or remove it. |
| Experiments | Freeze a dataset and configurations, collect results, review an anonymous ballot and compare repeat runs. |
| Simulation | Inspect verified history first. Compare a task, project or milestone with changed limits, stricter gates, another recorded skill version or different routing labels. |
| Task board | Choose **New task**, define a goal and checks, enter a dollar cap and grant specific actions per tool. No tool is granted automatically. Filter by progress or remaining budget. Open a card to record a first step and preview a request. The budget bar separates final costs and holds. Shared budgets can limit what is available. |
| Approvals | Compare the available funds then and now. Review what changed, the exact target, maximum and permissions. History links decisions back to their original requests. Choose a decision, supply a reason and confirm. **Reserved** lets you settle actual costs, report overruns and resolve an incident. Confirm a real excess only against a reviewed bill. Record a received credit from task details. |
| Skill library | Configure the four model labels. Review changes to a template or choose **Save as copy**. If another window has saved changes, reopen the latest settings before trying again. Granting a permission to a skill still requires an explicit grant on each task. |
| Evidence | Select a task. Record a private source, quote it, then check the quote against a criterion. Record a versioned artifact for text and JSON checks. Expand a requirement to inspect the method and revision, compare conflicting records or start a fresh check. Passing a selected test does not establish that it covers the requirement. |
| Analytics | Use **Record outcome** on a task to ship, park or kill it. Resume parked work from its card. Update a shipment at later checkpoints. Compare results at shipment, seven days or thirty days. The latest view labels the checkpoint for each task. Spending follows the skill on the original request, even for refunds. |
| Handoffs | Choose a task and inspect all three Markdown tabs. Shareable is the default. Review the profile and optional starting event, then download the same bytes in a ZIP. If any file, the task revision, funding context or available funds change, review the new preview first. Private files include source text. No packet is sent anywhere. |

Try **Audit checkout accessibility** in the demo. Its write request has a $2.50 ceiling. Approving once reserves that amount. Settling at $1.17 brings the task’s recorded spend from $11.50 to $12.67. The remaining $1.33 of that hold becomes available again. No payment or file edit occurs.

Tab then Enter skips the sidebar. Changing pages moves focus to the new heading. In the narrow menu, Tab and Shift+Tab cycle through visible controls and Escape returns to the menu button. Ctrl+K or ⌘K opens search. Enter chooses the first matching page, task or saved skill. Escape closes a dialog. The moon and sun switch modes. Browser storage holds appearance and the order and visibility of Today sections. The Activity panel follows one task across pages until closed. The menu collapses on narrow screens. State refreshes on focus and every 30 seconds while visible, outside dialogs. An unchanged view reuses the loaded tasks. A manual refresh always requests the full view. Overview lists and checkpoint differences show up to 24 rows per page. Use **Refresh** after another operator command. If a save times out, check the task log before trying again.

## Require a specific test

Try **Evidence → Audit checkout accessibility** in practice mode. Under **Keep the summary under 80 words**, choose **Run test**. The current summary is already selected. Review the rule and confirm **Run test** to save the result. This leaves the pending approval untouched.

1. In **New task**, enter one requirement per line under **What counts as done?**. The selected skill adds its own requirements.
2. Under **Required tests**, choose **Word limit** for a requirement like “Keep the brief under 50 words.” Name the draft `brief` and enter `49`. Check the sentence in the preview. Other choices check exact text, a heading, a JSON field or a unique quote. **No fixed test** leaves the choice of check open.
3. Select **Create task**. The rules are now fixed for that task. Editing a skill template cannot change them.
4. Open the task in **Evidence** and choose **Add draft**. Enter a revision like `r1` and paste the draft as a single line. The file reference is just a label. For **Unique quote**, use **Add source**, then **Add quote**. Center fills in the required words.
5. Choose **Run test**. If the draft changes, save the next revision under the same name and run the test again. A changed source needs a new quote. See [Evidence and handoffs](proof.md) for method details.

The task summary includes the words you enter in a test. Keep them free of sensitive material. Someone still needs to decide whether the test measures the intended requirement.

## Interpret the numbers

- Assigned skills counts distinct skills on open tasks. Model names are routing labels. Center has no runtime agent processes. The board derives its columns from history, review checks and outcome. Start, approval and outcome controls record the events that move cards.
- All money inputs use dollars with at most two decimals. Native decisions use integer cents. Spend includes settlements and confirmed excess charges less credits. An unresolved dispute pauses new paid requests across the shared budget. The chart groups events by local calendar day. The overview counts independent caps once. Each group contributes the smaller of its shared limit and its combined task caps. Individual grants, holds and caps still constrain an action.
- Net per hour uses only shipments with measured time. The initial shipment treats zero minutes as unknown. A later observation may record measured zero. Zero total minutes yields a dash.
- An incomplete scan or unreadable plan replaces the main views with diagnostics and recovery. After checking the affected records and any independent financial register, refresh to reopen the workspace. See [recovery](operations.md#recovery-drill).

## Local suggestions

**Task guide** works without a model. Choose a task to see its costs, pending decisions, dependencies and missing checks. Select the steps you want and review the list before adding them. The [planning guide](planning.md) explains saved views and templates. In Analytics open **Estimates and shared budgets** to compare costs or permanently group eligible tasks, or **Evaluation lab** to [compare recorded results](insights.md).

To try model suggestions, first start your own trusted llama.cpp server on this machine with a model alias, for example `center-test`. Use that same alias and port at launch.

```sh
python3 -B dashboard/server.py --demo --local-model center-test --model-port 8080
```

Open **Task guide → Local model suggestions → Review model input**. Inspect the exact fields before sending. The default preview includes effective grants, review gates, skill names, numeric bounds, constraint hints and task status. Sharing goals, individual constraint texts, requirement labels or literal test expectations requires selection. History and proof payloads stay out. Use a trusted local server that supports structured replies. The model ranks a fixed list of checks. Center supplies the text, flags possible conflicts independently and records the origin of selected steps. You can cancel generation and continue with the offline guide. See [local review](advisor.md) for timing, limitations and removal controls.

## Storage and builds

Choose one or more distinct skills when creating a task. Compare saved, archived and task-specific versions before reuse. Each output has its own editable test mapping. Set required tests separately at intake to enforce a test on a requirement. V1 tasks are read-only here. Migrate to a new directory using the CLI. The dashboard [backup workflow](recovery.md) includes settings, plans and skill versions. Preserve `.dashboard/` separately when using native-only backup or migration.

For a source checkout, build the chosen native engine and the web assets once. Node 22+ and npm are recommended for development. Installing dependencies may require registry access. In a prepared kit the generated assets are already under `dashboard/public/`.

```bash
bash blood/build.sh
cargo build --release --locked
npm ci --prefix dashboard
npm run build --prefix dashboard

# Checks use temporary stores and require both native builds.
python3 -B -m unittest discover -s dashboard -p "test_*.py" -v
npm test --prefix dashboard
```

The browser checks use local Chrome. Override `CHROME_BIN` for another Chromium executable. They exercise both CLIs, empty and populated stores, cross-writer conflicts, mobile navigation, light and dark modes, policy and evidence workflows, and byte comparison of exported files. Screenshots go to `target/dashboard-*.png`. Run `bash dashboard/check.sh` for the combined native, API and browser release check. Use `python3 -B dashboard/measure.py` to measure cold and warm summary reads on 15, 100 and 1,000 synthetic tasks.

The dedicated read-only checkpoint comparison accepts one raw JSON file up to 6 MiB. The adapter caps ordinary requests at 256 KiB, event fields at 8,192 bytes, and native store scans at 32 MiB or 10,000 tasks plus the envelope ledger. The overview uses one versioned native summary for changed tasks and loads private evidence only when opening individual records. Use the native tools for larger stores, advanced accounting, batch evaluations and recovery.

## Offline kit

After building the assets and both binaries, run `python3 -B dashboard/kit.py x86_64`. For ARM64, first prepare the cross-builds with `bash comparison/emulate.sh` using the compiler, sysroot and QEMU paths described in that script, then use `python3 -B dashboard/kit.py arm64`. The archives in `dist/` contain named assets, licenses, guides, samples, reports, operator scripts, the adapter and the two architecture-checked executables. References to development sources, tests and build tools in these guides apply to the full source checkout. Extract into an empty directory, enter `center/` and use the launch command above. ARM64 correctness was tested in emulation. Native hardware performance remains unmeasured.

## Center 0.3

See [the review and recovery walkthrough](v03.md) for offline comparisons, separate model checks, selective retries, private decision records and the handoff cost breakdown. The original read-only command-line workflows remain available on both engines.
