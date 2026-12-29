# Work from a project to its evidence

Open **Today** for a decision queue, or **Projects** to investigate the work behind a number. All pages use the same disposable projection of the current native history and the saved plans. Press Ctrl+K to find any page. Try the workflows in a temporary demo first.

## Review a delivery

1. On **Task board**, open a task and assign a project, milestone, date and estimate. Add a dependency and a subtask. Check the waiting list in **Projects**.
2. On **Evidence**, use the linked records to follow a source revision to quotes, claims, tests, corrections and decisions. Selecting a link clears filters and focuses the related entry. Text in a record cannot invoke a tool.
3. After the checks pass, complete the plan. **Ready to close** requires active work, verified native checks, no unresolved concerns, pending approvals, holds or incidents, a readable workspace, no unfinished checklist items and satisfied dependencies. A dependency needs a recorded shipment, verified checks and a complete plan of its own. This propagates through the graph. A missing task stays unresolved.
4. A human can still report a shipment with an incomplete plan or insufficient proof. The outcome remains visible. A later dispute or withdrawn test reopens review for the delivery and makes dependent tasks wait again. Resolve the dispute and recheck any changed evidence. A waiver gives a distinct result and does not count as verified.
5. Choose a prior event in **Handoffs**. Review the differences in ACCEPTANCE.md, including disputes opened and resolved in the same interval. The native packet reports evidence and costs. Plans are dashboard records, so the panel shows them separately and excludes them from the download.

Today prioritizes incidents, approvals and settlements, then evidence, due dates, verified work and other active tasks. Within a decision category the oldest request appears first. Dates use local calendar days. Budget warnings use settled costs plus holds versus the estimate, or available funds at or below 20% of the task limit. An overdue task can still have valid proof. Review the linked record before acting.

## Review money and skills

**Budgets** shows the current member balances and transaction history. Before sharing a cap, compare the revision, limit, spending and holds on each proposed member. Center rechecks every value inside the native write lock. Any change requires a fresh review. A rejected proposal cannot enroll a subset. Membership is permanent. Back up and reconcile before migrating older groups.

**Analytics → Returns and reliability** groups tasks by project, assigned skill snapshot, requested route or month of latest outcome in UTC. Each group includes the task once. Tasks can contribute to several skills or routes. Never sum overlapping groups. A route label records a requested configuration and does not establish which model ran or caused an outcome.

- Net equals most recent reported revenue less current settled costs and any direct cost in that observation. Open tasks contribute settled costs. Resuming a parked task removes its old outcome from current returns.
- Net per hour uses only tasks with measured minutes. Missing time is excluded. A zero denominator shows an unknown rate.
- Cost per verified delivery divides the entire cohort cost by the number of shipped tasks with verified checks and complete plans. An empty denominator gives no rate. The corrections count uses withdrawn checks in the linked tasks and does not assign fault.
- For isolated model comparisons, open [Experiments](insights.md). For local planning assistance, read [Review a task](advisor.md). A model never updates routes, approvals or skill templates.

## Keep facts explicitly

**Knowledge → Add fact** requires a project, a source reference and a supporting quotation or evidence. A task and event link are optional. Review the source before choosing **Verify**. Verification records your judgment. Center never fetches the source or verifies the truth of the text. **Replace** preserves the earlier fact as superseded. Removing a replacement leaves earlier entries superseded. **Remove** deletes the selected fact from this notebook, including its quotation. Earlier backups retain copies. Search stays in the current page.

The local notebook lives in `.dashboard/knowledge.json` and is limited to 2,000 facts and 4 MiB. The dashboard loads it on demand. Its text is excluded from summaries, suggestions, simulations, evaluations and packets. Backup checks read the book to validate links. Do not put secrets in the notebook or any other file.

## Try a different policy

1. Open **Simulation** on an existing task, including a stopped one. Pick a task, project or milestone. Project scopes use exact saved names.
2. Adjust the selected task limit or swap to another recorded version of the same skill. Add stricter gates or a route label for the whole scope. Existing gates remain. The native intake validator checks the proposed specs.
3. **Run simulation** creates fresh disposable v2 tasks and budgets. Other group members retain their current commitments. Within the selected scope, events replay in task order, merged by timestamp with task ID as the tie breaker. Wall clocks cannot establish exact historical order across files. The tool tests alternative assumptions and cannot reconstruct an invoice.
4. Review the recorded and proposed decisions side by side. Historical approvals and rejections apply only to corresponding pending requests. Newly gated requests with no recorded approval remain pending. Costs follow only corresponding allowed actions. The results count skipped follow-ups. The engine evaluates records locally without running tools or models.
5. Compare forecast gaps. The forecast uses the greater of each task's estimate and its simulated spending plus holds. Missing estimates remain unknown. A task that fits its own cap may still exceed a shared limit. Budget fit cannot guarantee delivery.

The scope is bounded to 32 tasks and 600 events with a time limit. The simulation exercises policy and cost events. It excludes evidence payloads, model quality, future prices and the reasoning behind operator choices. Changing a model label alone has no monetary effect. Replaying a historical decision never authorizes a new live action. Refresh after changing any inputs.

## Recovery and scale

The dashboard warns near 1,500 tasks or 24 MiB of native task and ledger data. The scan limit is 2,001 native files including the shared ledger and 32 MiB. Review the [measured workloads](results.md) and [complete backup procedure](recovery.md). Keep a trusted checkpoint outside the workspace. Verify it against actual spending before using an older copy.
