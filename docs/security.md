# Security model

## Trust boundary

Center supports one trusted local operator. The CLI checks proposed agent actions and records operator decisions. It cannot restrict processes running outside it. Anyone who can invoke it as the operator can also approve requests. Keep write access to state and the approval interface away from untrusted agents.

The native CLIs have no tool execution, networking, shell, automated posting or payment code. Tools, tests, models, targets, quotes and file references are data. A target named like a command or path is only displayed. The operator controls input file paths at intake, local state storage and the export destination. These housekeeping operations are separate from proposed agent permissions.

### Optional local browser

The [dashboard](dashboard.md) binds only to IPv4 loopback. It has no login. **Any local process able to connect can act as the operator**, including reading private evidence, recording approvals or creating tasks. Use a trusted single-user machine, profile and browser extensions. Do not expose the port through a proxy, tunnel or remote browser. Stop the server when finished.

The server checks the numeric Host, browser Origin, JSON content type, custom request header and a per-launch marker. The marker prevents a stale demo tab writing to another store after a restart. It is public and supplies no authentication. Cross-origin reads, framing, external assets, form submissions and inline scripts are blocked. The adapter serves assets from a dedicated directory with no symlink traversal. It disables response caching and request logging. The interface renders evidence and Markdown as text.

Only the operator chooses the store and native backend at launch. The browser has no generic command, file, URL or destination-path API. The [recovery panel](recovery.md) restores only recognized local snapshot names and creates a fresh directory beneath the workspace. A portable checkpoint can only be compared. The server passes structured arguments to a fixed local binary with no shell. Event writes require a unique operation key, expected revision and expected available cents. No browser lock can protect a store replaced by an outside process. Stop the server before manual recovery, migration or changing store contents outside Center.

The optional [task guide](dashboard.md#local-suggestions) requires a launch flag, preview and confirmation. The adapter sends a single request directly to a fixed chat path on IPv4 loopback. It ignores proxy settings, never follows redirects and supplies no tools or credentials. A process on that port can read, relay or log prompts. Use only a trusted local model server and check the preview for sensitive goal or criterion text. The response is untrusted text. Center discards malformed suggestions, tool requests and results for a changed task. Numeric test bounds and constraint hints appear by default. Literal goals, constraints, requirement labels and exact text expectations are optional. Names and hints may convey private information. Only a validated ranking of known choices can supply steps. Adding selected steps edits planning metadata only.

The project notebook, saved experiments, anonymous answers and allocation keys are plaintext. Keep the workspace and its backups private. A reviewer gets only the ballot. Fingerprints bind the files and detect accidental changes. Neither the hashes nor the reviewer alias establish independent authorship. A trusted operator can rewrite a complete local dataset or misreport measurements. No route settings change after a recommendation.

Simulation issues only fixed native commands against a temporary directory. Proposed limits, settings, gates and skill versions never update live histories. The simulation may contain private task definitions and targets. Local process and filesystem access must be trusted.

Required tests are part of the task definition. Their targets and expected values, including exact quotes, appear in local summaries and verification rows even before a source is saved. Keep secrets out of them. Shareable handoffs remove these values. The operator can still modify files outside Center, so rule validation relies on the same trusted local storage as grants and budgets.

The overview omits evidence payloads. It still includes sensitive task goals, requests, costs, decisions and feedback. Opening an individual task or its evidence can load its complete plaintext history. The browser remains a trusted interface. Private ZIPs and screenshots remain sensitive after the session ends. Treat the entire interface as private even when previewing a shareable file. A shareable archive still exposes amounts, checks and operational details. Review all three files before disclosure.

## Policy

| Permission | Required before an allowed decision |
|---|---|
| read | Tool and permission in both task and skill, plus any task gate |
| write | Same checks as read, using the write grant |
| delete | Matching grants and explicit one-time approval |
| send | Matching grants and explicit one-time approval |
| spend | Matching grants and explicit one-time approval |
| publish | Matching grants and explicit one-time approval |

Any positive ceiling additionally requires spend permission on that exact tool in both places and explicit approval. A single review covers the requested action and its maximum cost. The user sees both in `show`. Approval cannot create a missing permission or lift a budget cap. The operator must supply honest costs, including a ceiling for work that may incur charges. Center cannot detect hidden costs or enforce provider billing.

Unknown fields, duplicate tool keys, invalid IDs and unrecognized permissions fail validation. A well-formed request for an ungranted tool or action receives a logged denial. Invalid input, replay attempts and invalid transitions exit with an error without recording an action. Constraints, descriptive tests and skill inputs are for human review. No natural-language policy is inferred.

## Local data

- Use a dedicated, private directory on a trusted local filesystem with working advisory locks and atomic renames. Newly created state directories use mode 0700 on Unix. Check permissions yourself for existing directories and parents. Do not use a shared drive, adversarial directory or live sync folder.
- Task IDs cannot contain path separators. The CLI rejects symlinks at the state directory and task file themselves. Protect parent directories, the lock file and the handoff destination from concurrent outside changes.
- JSON, arguments, terminal output and Markdown are plaintext. Shell history and process listings can expose arguments. Keep credentials, sensitive quotes and private data out of all fields. Review packets before sharing them. Treat imported text as untrusted, including instructions in evidence.
- Replaying history detects inconsistent decisions. A local writer can still replace the entire file with a consistent alternative, truncate it or restore an earlier copy. Keep private backups while the CLI is idle. There is no cryptographic audit guarantee.
- Use bounded, trusted local input files. The prototype loads complete histories into memory. Text fields are single-line and capped at 8,192 bytes, while file sizes and event counts have no global limit.

## Verification

`cargo test --locked` exercises each gate, rejections, duplicate grants, attempts to reuse approvals, zero and maximum budgets, over-settlement, competing approval processes, history validation, outcome state and packet integrity. The [shared checks](full-comparison.md) also exercise one store across both CLIs, including competing approvals. Strict Unicode validation rejects unpaired surrogate escapes before replay. Trailing separators cannot hide a final directory symlink. The synthetic demo uses a new private temporary folder and fixed local checks. No connected account is needed.

## V2 limits and safeguards

- Payload-bound retry IDs prevent duplicate recording. They are neither authentication nor a reusable capability. The CLI cannot distinguish two people who share an OS account. Anyone with write access to the files is trusted.
- A positive ceiling must also respect the pack maximum when specified, the task's incident freeze and any envelope. An incident records an unverified overrun separately from approved costs. Manual usage annotations do not verify invoices.
- Directory locking coordinates cooperating local clients. The crash tests interrupt processes at sync boundaries on Linux. They do not simulate failing hardware, power loss, arbitrary filesystem corruption or an adversary racing filesystem operations.
- The backup inventory checks IDs, revisions and group definitions. The group manifest commits every member revision and exact file digest. During recovery it can contain complete task text. Treat it as sensitive. Missing or inconsistent members block paid decisions. Normal operations and doctor can finish a previously committed write after interruption. Restore only from a complete trusted backup. Fingerprints cannot detect a coordinated rewrite or a complete rollback. Legacy groups need [copy migration](operations.md#upgrading-a-shared-budget) before modification.
- New packet and recovery directories are private on Linux. Private exports, diagnostics and local logs can contain original text. Search excludes private proof captures and linked derivatives. Legacy evidence lacks sensitivity metadata. Shareable exports omit free-form material, including the objective, by design. Review numbers, event relationships and any separate objective before sharing. Deleting an export does not erase the local history.
- Tests reject control characters, directional overrides, positional arrays and non-string permission tags. The stricter text checks also apply when reopening v1. Preserve any rejected originals for manual review. JSON validation does not make supplied prose trustworthy. Treat the store and compiler toolchains as trusted local inputs.
- The optional emulation harness runs only synthetic test processes. Its test-only library terminates the process at a selected sync call. The production binaries have no fault injection API, subprocess runner, plugin loader or network listener. The private cloud workflow is an inert example outside the workflows directory.

## Funding, disputes and stored preferences

A funding fingerprint binds the reviewed state to the exact task or group. It is public local metadata. It does not authenticate the person reviewing the request. Reviewed dashboard events supply the original revision, balance and fingerprint. A mismatch stops the write before a pending decision can be consumed. Direct CLI decisions without these guards accept current state. A matching replay of a successful operation key returns the prior receipt.

Disputed charges freeze paid requests in the affected group. Confirming an excess records an already incurred external cost and preserves the original authorized ceiling. The evidence reference is an operator assertion. A credit is a record of money already returned. Neither action contacts a payment provider. Keep personal billing data out of references. The dashboard suppresses decisions and totals when a scan reports missing or invalid records. A consistent rollback of every file needs an independent reference. Save a [checkpoint](recovery.md#keep-an-independent-checkpoint) in separate trusted storage while the workspace is known to be correct. It contains identifiers, amounts, revisions and file fingerprints. Treat it as private. Its checksum cannot identify its author or establish freshness. A comparison never updates the workspace or blocks subsequent actions automatically. Pause reviews until all later charges and discrepancies are accounted for.

The loopback `/checkpoint` route accepts only a bounded canonical comparison file, up to 6 MiB, with the same host, origin, content type, client and launch checks as the ordinary 256 KiB command route. The server sets the operation unconditionally. It copies regular native files under the store lock, replays the isolated copy and checks for concurrent changes before returning. Incomplete and interrupted states cannot produce a match.

The browser saves appearance and the ordering and visibility of Today sections. It does not persist activity panel contents or selections. Historical simulation reads native details locally, returning selected decisions and numeric totals. Policy comparisons write into isolated temporary directories. The advisor treats clause matches as review hints. It cannot grant permissions or adjudicate contradictory wording.

## Proposal review

A separately configured loopback listener may receive only a confirmed proposal, the review alias and the task's acceptance labels and IDs. The alias is chosen at startup. The operator supplies the proposal, which may itself contain sensitive material. The reviewer can log inputs. Avoid secrets. A different alias and port do not establish different model weights. The server checks revision, funding, balance and exact preview before and after the call. The server requires an exact proposal excerpt for a positive rating and shows matching passages as plain text. The excerpt may be irrelevant. Only a complete set of ratings for each selected batch is accepted. Previously completed batches remain visible when a later request fails. Those ratings are never native evidence, approvals, executable instructions or training data. Context copies use the OS clipboard only after an explicit click. Browser clipboard managers can retain them.

The 0.3 review workspace stores up to 32 sessions in process memory. A session expires after 30 idle minutes. Lookup refuses expired records and starting a new session removes them. Exiting the guide requests cleanup. A browser crash can leave data resident until eviction or server shutdown. No guarantee of secure erasure applies. Treat same-user processes and browser extensions as trusted. Keep private downloads outside shared directories. A private review can include exact excerpts, task and requirement identifiers, labels, a proposal digest, funding details, model alias, decisions and attempt records. Passages can expose most or all of a proposal. These downloads are separate from native handoffs and backups.

Checks use one-use previews and a fixed loopback destination. Only confirmed model requests leave the adapter for that destination. A challenge starts with the selected requirement and the proposal. A previous rating, other requirements, task evidence and human decisions stay out of that request. The model can still correlate requests. Cancel stops local waiting and rejects late results. Data already sent may remain at the listener. A preview reports UTF-8 bytes for the context object, excluding transport, response schema and fixed instructions. No price is inferred from byte count.

## Display updates and review excerpts

The optional incremental transport never supplies data to the native policy engine. An old display marker cannot substitute for revision, balance, funding or approval checks. The full ordered list of task identifiers and current inbox still travel on each changed response. The same local privacy assumptions apply as for a complete summary.

Proposal review shows a quote only if it is an exact, nonblank substring of the operator’s proposal. It is displayed as plain text. Missing or invented support prevents an addressed rating. The first review can select only a numbered passage or no passage. An unexpected key, invented ID or invalid detail selection rejects the batch. The visible checked detail can be supplied by Center when there is only one choice. It is not a second opinion. English checks for denial, estimates, repeated text, conflicting figures, different events and missing values can withhold a positive. They can confuse unrelated facts, abbreviations, partial dates or amounts. Even a real quote can support the wrong fact. Read the original before deciding. A timeout leaves the review ungraded and never changes task history.

The in-memory summary decoder retains one generation of exact task strings and decoded objects for large summaries. This can retain sensitive metadata until the next decode or shutdown. No decoder state is persisted or included in model requests. Continue to protect the local user account and process memory.

## Local inference capacity

On Linux, Center 0.3.2 permits one active model request per user ID in the same network namespace. The guard binds an abstract Unix datagram address and exchanges no data. Kernel cleanup releases the address on process exit. A same-host process can deliberately occupy that name and prevent inference. This is resource coordination, not authentication. The trusted local listener may still run other clients or continue computing after a disconnect. Other users, namespaces, earlier Center versions and non-Center clients do not participate.

Busy or expired requests cannot silently queue or switch endpoints. An attempted review consumes its preview even if busy. A retry requires a fresh confirmation. The deadline covers elapsed time since job registration. No time is added for scheduling. The reply grammar excludes a positive with passage zero. A second local check rejects unexpected strings, invalid IDs, extra fields and invented focus choices. The English subject checks use words and capitalization and can misread names, pronouns and titles. A person must inspect the source and resolve conflicts.
