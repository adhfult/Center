# What Center can learn from Gambit

**Implemented in [Center 0.3](v03.md).** See the measured results and remaining limits before relying on the optional reviewer.

**Original recommendation.** Start with a review that actively looks for contrary evidence. Build it as an operator-controlled check on a specific proposal. Preserve every finding and counterexample. Leave execution, budgets and acceptance under the existing controls.

This is a design proposal. The comparison covers selected documentation, Blood modules and tests from [Gambit at 345139c](https://github.com/gambit-agent/Gambit/tree/345139c10b8cf6e5b1ce9cc10e06b669aa04f2d5). It is a source review. Gambit was neither installed nor run, and Center has no runtime dependency on it.

## 1. Challenge a positive rating

Gambit separates author context from review and asks a checker to try to refute findings. Its [review design](https://github.com/gambit-agent/Gambit/blob/345139c10b8cf6e5b1ce9cc10e06b669aa04f2d5/docs/review.md#L23-L39) and [checker instructions](https://github.com/gambit-agent/Gambit/blob/345139c10b8cf6e5b1ce9cc10e06b669aa04f2d5/blood/review/prompts.blood#L118-L124) are useful even for a read-only tool. The [verdict handling](https://github.com/gambit-agent/Gambit/blob/345139c10b8cf6e5b1ce9cc10e06b669aa04f2d5/blood/review/findings.blood#L251-L314) uses the first recognized verdict per assigned ID, leaves missing verdicts undecided and filters refuted findings from the surviving list.

Center already has [native requirement checks and disputes](proof.md#dispute-a-result). The optional proposal reviewer has a different job. It sees requirement labels and a proposal before the work is verified. In [the 0.2.2 trial](v022.md#fresh-results), it accepted two incompatible counts. A literal quote alone could never settle that question.

### Example for a dashboard prototype

| Field | What the operator sees |
|---|---|
| Requirement | Give one consistent number of mugs per carton. |
| Supporting text | “The vendor will pack 12 mugs per carton.” |
| Contrary text | “The invoice lists 15 mugs per carton.” |
| Finding | The amounts disagree. The proposal does not say which source supersedes the other. |
| Next decision | Ask which count is authoritative. Keep the requirement open until the discrepancy is resolved. |

The example uses the synthetic trial. It is now a regression case. Do not use it to measure accuracy after changing the reviewer.

### Smallest implementation worth testing

1. Add **Check for contradictions** beside an advisory rating. Show the exact requirement and proposal before the operator consents. An offline path lets the operator highlight two passages manually. Do not send private sources, task history or the author's explanation.
2. Pin the task revision, funding state, proposal digest, requirement ID and text, and review version. Request a contrary passage independently. Give the checker the original question and text before showing the first rating. A different alias does not establish a different model.
3. Validate exact character spans against the proposal. Return **Conflicting evidence**, **No conflict found**, or **Could not finish**. No conflict found is insufficient to mark a requirement fulfilled. Duplicate IDs, unknown IDs and invalid offsets must not silently select a result.
4. Let the operator explicitly save a private decision with both passages and a reason. Keep the original finding, rejected finding and resolution visible. Link to the existing dispute flow for a recorded native test. Scope the initial prototype to transient review. Persisting private excerpts needs separate consent, backup coverage and redaction tests.
5. Invalidate both ratings when the proposal, requirement or revision changes. A late reply must never affect the replacement text. Keep generated text out of commands and native acceptance events.

**Release test.** Freeze a new independent set before prompt or threshold changes. Pair contradictory amounts with legitimate multiple amounts, such as units per carton versus total units. Include negation across line breaks, superseded prices, missing fields, deceptive instructions and partial requirements. Compare first-pass and challenged decisions on the same cases in randomized order. Record missed positives, false positives, abstentions, timeouts, latency and cost separately. Require zero false positives on the designated contradictions, at least 80% overall agreement, no failed calls and no drop in correctly recognized supported requirements before making a recommendation. A small synthetic pass would justify a larger trial only.

## 2. Keep interrupted reviews visible and resumable

Gambit's [review tests](https://github.com/gambit-agent/Gambit/blob/345139c10b8cf6e5b1ce9cc10e06b669aa04f2d5/blood/review/lib_tests.blood#L53-L80) distinguish interruption from a clean review and require verification before treating a fix as resolved. Center's local trial saw a timeout, a disconnect and an unavailable server. None says anything about the proposal itself.

- Show **9 of 18 reviewed** with failed criteria in a separate list. An unanswered item must never appear as missing evidence.
- Offer **Retry unfinished checks** only after an explicit preview of the remaining data and cost. Keep the original failure and the retry as separate attempts. Refuse stale retries and repeated IDs.
- Test a disconnect after one successful response, a changed proposal during a retry, cancellation and a second response for the same attempt. Check both native histories before and after. They should be identical.

This is the lowest-risk companion change. It can use the same pinned input and attempt identifiers as the challenge workflow.

## 3. Explain the cost of review and handoff

Gambit's [usage guide](https://github.com/gambit-agent/Gambit/blob/345139c10b8cf6e5b1ce9cc10e06b669aa04f2d5/docs/guide.md#L174-L196) separates context and spending by purpose, agent and model. Center should show how much work went into drafting, checking, correcting and handing off each task. Keep observed charges, estimates and unknown amounts separate. A route label alone cannot establish who did the work.

Start with read-only reporting. For each handoff, show recorded cents, unresolved commitments, recorded losses and missing cost information. Show the byte size of the proposed context before any local model request. Use tokens only with a known tokenizer or measured provider response. Test that grouped totals reconcile to each task and shared envelope, refunds are counted once, and missing prices never become zero. Preserve [whole-cent reservations](operations.md#cost-reconciliation) before any approved cost.

## 4. Show recovery conflicts before the operator switches stores

Gambit's [change recovery tests](https://github.com/gambit-agent/Gambit/blob/345139c10b8cf6e5b1ce9cc10e06b669aa04f2d5/blood/changes/lib_tests.blood#L38-L55) protect later edits. Center already verifies backups, compares checkpoints and restores to a fresh directory. Improve the [recovery screen](recovery.md) by grouping existing differences into unchanged, advanced, missing and conflicting records. Highlight changes to shared commitments first. Never splice together histories from different generations. Test a later refund, a removed sibling and a valid older snapshot. Verify that both source directories are byte-identical before and after the preview.

## Boundaries

Keep Gambit's execution modes, shell tools, plugin runners and autonomous delegation outside Center. The useful design transfers are independent checks, explicit incomplete states, inspection of costs and preservation of contrary evidence. None requires access to another project or a background agent.
