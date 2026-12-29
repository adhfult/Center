# Back up and restore a workspace

Use **Workspace settings → Backups and recovery** for a complete local copy. Check the full path, number of tasks and storage size before creating a backup. A new empty workspace is labeled separately. If the check fails, pause cost approvals. Keep a copy of the damaged workspace and use a known complete backup.

## Create and check a backup

1. Select **Create backup** and **Confirm backup**. Center writes to a new private directory under `.snapshots/`. It never uploads, sends or publishes the files.
2. Select **Verify backup**. Center checks the file list and contents, then runs the native restore and replay in a disposable directory. This also checks that dashboard settings can be loaded.
3. Copy the entire timestamped folder, including hidden files, to separate trusted storage. Preserve its exact directory name. Protect it as carefully as the active workspace. It contains plain-text records, including private evidence.

Each copy includes task histories, their frozen rules and skill packs, shared budgets, an inventory, the configured model labels, saved skills and archived versions, plans, views, workflow templates, project facts and experiment records. Other snapshots and previously restored workspaces are excluded. Browser theme preferences and separately exported downloads stay with the browser. A practice session loses all local copies when its server stops.

### What verification means

Check workspace distinguishes unreadable native records, shared member mismatches and legacy groups needing migration. For a discrepancy use the native `envelope-status` report to compare expected and actual member revisions. Pause paid work until reconciled. A complete rollback that also replaces the ledger cannot be detected from local files alone.

Workspace checks, backup, verification and restore check references from plans, dependencies, templates and saved facts. Verification compares the backup with live task histories, balances, group definitions and dashboard files. The comparison can be unavailable when live files are damaged. A byte-perfect snapshot can still contain dangling references. Such a copy is labeled incomplete. Restoring it requires explicit inspection confirmation and always uses a fresh directory. A corrupt native ledger cannot be captured this way. Preserve the original separately and check a known good copy.

## Keep an independent checkpoint

1. While the original workspace is known to be correct, choose **Download checkpoint**. Keep this small JSON file private on a separate trusted device. Record which workspace it belongs to. Refresh it after important decisions, settlements, excess costs and credits. Keep earlier versions until the latest is reconciled.
2. For recovery, launch the restored directory separately with `--store`. Open **Backups and recovery**, select the latest trusted checkpoint and choose **Compare checkpoint**. The selected file goes only to the local dashboard. Comparison reads the workspace open in that window, regardless of the local backup selected above.
3. Pause approvals if tasks are missing, revisions went backwards, the same revision has different contents or shared funding changed. Review both sets of figures against independent receipts. More events cannot establish that the earlier history survived. A match covers the two recorded moments only. Compare again after edits and account for all charges since capture.

Checkpoints contain a UTC timestamp, task and shared budget IDs, revisions, exact cents, funding fingerprints and SHA-256 hashes of native files. Authorized spend and confirmed net excess loss are separate. The file omits goals, evidence text, dashboard settings and paths. Byte changes such as reformatting can produce differences. A checksum detects accidental edits. Anyone able to replace this file can also recompute it. A stale or replaced checkpoint can hide a rollback. Keep a complete backup as well.

Center copies the native files under the workspace lock, replays them in a temporary private directory, and checks the live file identities again under lock. Missing shared members, unfinished writes, unreadable tasks and concurrent changes block a match. Only the original, unedited JSON is accepted. Downloads require at least one task and a complete checkpoint within 6 MiB. The separate comparison endpoint accepts only the raw checkpoint. An empty workspace can still be compared with a previously saved file.

## Restore without overwriting

Choose a backup, verify it, then use **Restore a copy → Confirm restore**. Center rechecks the files and replays them again. The result appears under a unique directory in `.recovered/`. The active workspace remains untouched. To inspect it separately, supply the displayed directory as the value of `--store` on the next launch. Check task counts, held costs, group members and actual balances before approving work. A healthy snapshot can still predate real spending.

To recover a copy from another trusted device, place its complete, originally named directory under the private `.snapshots/` directory of a separate workspace. Keep directories owner-only on a local Linux filesystem. Use **Check workspace** and verify the copy. A local copy on the same drive cannot protect against losing that drive.

## Consistency and limits

- The native CLI stages a locked backup. The dashboard then acquires the same lock and checks all task and ledger file identities against the pre-backup scan. A concurrent native update aborts the capture. Dashboard settings are copied while the lock is held.
- A SHA-256 manifest records each file. The directory name includes a digest of the manifest. Verification independently enumerates allowed files and checks their contents before and after replay. This detects accidental edits, missing files and same-size replacements. Anyone who controls the store can replace the entire snapshot and its name. Keep an independent trusted copy.
- The adapter accepts only its own snapshot names, rejects linked or unexpected snapshot files, and publishes a restore only in a new directory. Workspace parents and operating-system access must remain trusted.
- Dashboard backup payloads are bounded to 64 MiB, 10,000 task files and 4,096 additional entries. Current dashboard limits also apply to live task files. A timeout can leave a finished backup. Check the list before retrying.
- CLI `backup` and `restore` cover native records. For complete dashboard recovery, use this workflow. Do not restore an individual task or split a shared budget from its member histories.

Run `python3 -B dashboard/test_recovery.py -v` with both local engines built. The tests use disposable workspaces, including mixed-engine recovery after damage.

After building the dashboard, run `node dashboard/checkpoint.browser.mjs` to check downloads and comparisons in a temporary workspace with each engine.

## Temporary storage for large backups

For 512 or more native entries the dashboard can ask the CLI to create its verified copy in an owner-only temporary directory under Linux `/dev/shm` if there is at least 192 MiB free and enough inodes. The adapter writes a private disk stage in batches of 96, syncs every file, checks the bytes and syncs the directory before the existing publication checks. If shared memory is unavailable the CLI uses disk directly. On slow disks the native step can time out after 250 seconds. The browser limits a recovery request to 300 seconds.

Normal cleanup removes temporary copies. After a forced stop, treat any leftover `center-private-*` directory, hidden disk stage and swap as sensitive plaintext. Check ownership and stop all writers before cleaning up. A temporary copy is never a recovery point. Use a separately kept checkpoint and check actual commitments before resuming work.

## Compare before switching

In **Verify backup** or **Compare checkpoint**, choose **Show tasks** to inspect changes by type. Check balances and shared commitments first. Compare recorded spending, losses, holds and remaining amounts with independent records. A changed shared limit or sibling settlement can affect a task whose own file never changed.

A backup can establish that the original terms and every saved event still match the beginning of a longer history. That produces **Advanced**. A compact checkpoint contains hashes and totals and cannot prove continuity. Longer histories there appear as **More events · unverified**. A shorter or divergent history needs investigation. A missing or unreadable shared member can prevent validation of the entire group. Treat an unavailable comparison as unresolved.

Preview uses disposable copies of the native files and rechecks the live fingerprint. Restores still create a separate directory. There is no merge, automatic switch or automatic permission to resume spending.
