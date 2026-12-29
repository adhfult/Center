# Evidence and handoffs

Use a v2 task for revision links. Every number below refers to an event in one
task. `center verify ID` prints the criterion IDs from the frozen task and pack
order. `task.1` is the first task criterion. `skill.2.1` is the first test of the
second pack, even if another test has the same text. The original `evidence`
command still records unverified reports by label.

## Require a specific test

The [sample task](../examples/required-tests.json) requires a particular quote from an interview and a draft under 50 words. Add this field to a new task to freeze those choices.

```json
{
  "required_tests": {
    "version": 1,
    "tests": [
      {"criterion": "task.1", "method": "quote", "expected": "quiet launch", "target": "notes"},
      {"criterion": "skill.1.1", "method": "max_words", "expected": "49", "target": "draft"}
    ]
  }
}
```

Use the skill order you intend to keep. Both engines check the references against that order. The target is a case-sensitive name for the source or draft, using 1–64 ASCII letters, digits, hyphens or underscores. All expectations are strings. A fixed word limit must be a positive 64-bit unsigned decimal integer without leading zeros. Literal tests preserve spaces and case. A fixed quote specifies the exact words to find once. Leave out surrounding context because it changes what gets counted.

```sh
export CENTER_DIR="$(mktemp -d)"
center validate examples/required-tests.json examples/skill.json
center new examples/required-tests.json examples/skill.json
center verify brief
center proof brief source notes Interview Notebook private 'A quiet launch.'
center proof brief quote 1 'quiet launch' 'Line 1'
center proof brief check task.1 2 quote unique
center proof brief artifact draft r1 Brief brief.md 'A quiet launch.'
center proof brief check skill.1.1 4 max_words 49
center verify brief --strict --json
```

Changing 49 to 50 or selecting another draft returns an error and records nothing. A matching test on a draft of 50 words records a failure. After you save a newer draft under the same name, run the same test against the new event. A waiver must refer to the required target and still blocks strict verification. A manual report cannot substitute for the required test.

Each listed requirement takes one built-in method. Use separate requirements for multiple tests on a draft. Unlisted requirements keep the flexible check workflow. Omit the entire field when no tests are fixed. Existing tasks stay unchanged. To change a rule, create a new task. The `repeat` command copies labels and reminds you to define tests again.

The private verification output and **ACCEPTANCE.md** show each rule even before it has evidence. Shareable handoffs show the method and remove the target name and expectation. Keep confidential words out of the definition because local summaries include the task spec. Passing tests only establish the specified conditions on the supplied text.

## Example from a fresh synthetic store

```sh
export CENTER_DIR="$(mktemp -d)"
center new examples/task.json examples/skill.json
center proof brief source notes 'Interview' 'Local transcript' private 'A quiet launch.'
center proof brief quote 1 'quiet launch' 'line 1'
center proof brief artifact draft r1 'First draft' brief.md 'A quiet launch.'
center proof brief check task.1 2 quote unique
center proof brief check skill.1.1 3 max_words 49
center proof brief claim 'The interview mentions the launch' 1 2
center proof brief decision 'Short or long draft' 'Keep it short' 'Small sample' 'More interviews' 5 6
center verify brief --strict --json
center handoff brief --preview --private
center handoff brief "$CENTER_DIR/packet-7" --private
center proof brief artifact draft r2 'Second draft' brief.md 'A quiet summer launch.'
center verify brief
center handoff brief --preview --shareable --since 7
```

The last verification reports the draft test as `stale_artifact`. Rerun it
with `center proof brief check skill.1.1 8 max_words 49`. Replacing a source
similarly makes quotes and checks tied to its older capture `stale_source`.

## Record formats

Append the following fields after `center proof ID`. Quote shell arguments
containing spaces. Every field is single-line text up to 8,192 UTF-8 bytes.
Supply the text itself. Center never opens the origin or local reference.
Keep sensitive material out of command history, terminal output and task files.

| Kind and arguments | Meaning |
|---|---|
| `source KEY TITLE ORIGIN private\|public TEXT` | The event number and timestamp identify this capture. Reusing KEY makes a new capture. |
| `quote SOURCE_EVENT TEXT LOCATOR [BEFORE AFTER]` | An exact, case-sensitive match. Optional adjacent words including spaces are joined literally to TEXT. Zero and multiple matches, including overlaps, are distinct. |
| `artifact KEY REV DESCRIPTION LOCAL_REFERENCE TEXT` | A new revision of KEY replaces the applicable one. Use a unique REV for each KEY. |
| `check CRITERION TARGET_EVENT METHOD EXPECTED [SUMMARY]` | Recompute a built-in on the captured revision, or attach a report. |
| `claim TEXT EVENT …` | Link 1–32 sources, quotes, artifacts or checks. |
| `decision ALTERNATIVES REASON UNCERTAINTY REVERSAL EVENT …` | Link 1–32 supporting records, including claims. |
| `correct EVENT REASON` | Withdraw a prior proof record while retaining it and the correction for inspection. Append a new record to replace it. |
| `waive CRITERION TARGET_EVENT REASON` | Record a separate, visible exception on a quote or artifact revision. |

Keys and revision labels use the normal identifier alphabet. Specify event
numbers and counts in decimal without signs or leading zeros. Run `center log ID`
to review the original fields and `center verify ID` for current applicability.

| Method and expectation | Rule |
|---|---|
| `quote unique` | The referenced quote must occur exactly once in its current source. |
| `max_words N` | The artifact has at most N whitespace-delimited words. |
| `contains TEXT` | The artifact contains the literal substring. |
| `heading TITLE` | The single-line artifact begins with `# TITLE` followed by a space or the end of the text. |
| `json_field NAME` | The artifact is a flat JSON object of strings with unique keys and a top-level field NAME. |
| `reported pass\|fail SUMMARY` | A person's report about a quote or artifact. The summary is required. |

A current failure and a current pass yield `conflict` with both event numbers.
Correct the mistaken record explicitly. Each criterion tracks stale checks by
artifact key or by the source key behind a quote. A fresh automated pass must
refer to the current revision of the same artifact or a new quote on the
current capture of the same source. Checking a different draft or recording a
manual pass cannot reinstate an earlier automated pass on another target.
If a check was attached to the wrong target, withdraw it explicitly with
`proof correct`. A waiver stays visible and never grants strict verification.

This rule is applied when reading existing histories as well. Some older
reports marked verified can now be blocked. Recheck those results before
relying on an earlier handoff. Histories and stored decisions stay unchanged.
Legacy reports cannot earn verified status. Missing checks, reported-only results, failures, stale targets,
open approvals, unsettled holds and unresolved incidents block verification.
Waived criteria have a separate status. A waiver never changes grants or funds.

`verify ID --strict` returns 0 only for `verified` and 3 for `blocked` or
`waived`. A reported shipment remains independent. Verification covers only the
supplied text and selected methods. The operator must judge whether the chosen
method actually tests the criterion and whether the captured text is authentic.

## Portable reports

```text
center handoff ID NEW_DIRECTORY [--private|--shareable] [--since EVENT] [--deterministic]
center handoff ID --preview [--private|--shareable] [--since EVENT] [--deterministic]
center packet ID --preview [--private|--shareable] [--since EVENT] [--deterministic]
```

Preview shows the three files in order. Export uses one locked snapshot and a
fresh directory. Compare the revision on all three files to the current task
before resuming. Use the previous packet's revision for `--since`. New events
carry a plus sign. The full history stays visible so supporting links still make
sense. Exports do not add events. `--deterministic` omits event timestamps.

- **SPEC.md** gives the objective, frozen scope, routes, pack versions, cap, free balance and next step.
- **EVIDENCE.md** links the original observations and decisions to their current status and costs.
- **ACCEPTANCE.md** lists criteria, open requests, holds, incidents and stop conditions.

Private is the default. A shareable packet keeps generated criterion indexes,
event numbers, validated method and permission names, decisions, outcomes and
cent balances. It removes even public source text, paths, timestamps, labels,
identifiers, the goal, feedback and other free-form fields. Removal markers
identify the omitted fields. Review the preview and supply a separately reviewed
objective to the recipient. Costs, event counts and timing inferred from order
can still be sensitive. Redaction leaves the original store unchanged. A packet
cannot authorize work, grant permissions or be imported as an approval.

Run `python3 tests/proof.py PATH_TO_BLOOD_CLI PATH_TO_RUST_CLI` to test both
writers and compare preview and exported bytes on synthetic histories.
