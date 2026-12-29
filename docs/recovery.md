# Back up and restore a workspace

Use **Workspace settings → Backups and recovery** for a complete local copy. Check the full path, number of tasks and storage size before creating a backup. A new empty workspace is labeled separately. If the check fails, pause cost approvals. Keep a copy of the damaged workspace and use a known complete backup.

## Create and check a backup

1. Select **Create backup** and **Confirm backup**. Center writes to a new private directory under `.snapshots/`. It never uploads, sends or publishes the files.
2. Select **Verify backup**. Center checks the file list and contents, then runs the native restore and replay in a disposable directory. This also checks that dashboard settings can be loaded.
3. Copy the entire timestamped folder, including hidden files, to separate trusted storage. Preserve its exact directory name. Protect it as carefully as the active workspace. It contains plain-text records, including private evidence.

Each copy includes task histories, their frozen rules and skill packs, shared budgets, an inventory, the configured model labels, saved skills and archived versions, plans, views, workflow templates, project facts and experiment records. Other snapshots and previously restored workspaces are excluded. Browser theme preferences and separately exported downloads stay with the browser. A practice session loses all local copies when its server stops.

### What verification means

Check workspace distinguishes unreadable native records, shared member mismatches and legacy groups needing migration. For a discrepancy use the native `envelope-status` report to compare expected and actual member revisions. Pause paid work until reconciled. A complete rollback that also replaces the ledger cannot be detected from local files alone.

All four operations check references from plans, dependencies, templates and saved facts. Verification compares the backup with live task histories, balances, group definitions and dashboard files. The comparison can be unavailable when live files are damaged. A byte-perfect snapshot can still contain dangling references. Such a copy is labeled incomplete. Restoring it requires explicit inspection confirmation and always uses a fresh directory. A corrupt native ledger cannot be captured this way. Preserve the original separately and check a known good copy.

## Restore without overwriting

Choose a backup, verify it, then use **Restore a copy → Confirm restore**. Center rechecks the files and replays them again. The result appears under a unique directory in `.recovered/`. The active workspace remains untouched. To inspect it separately, supply the displayed directory as the value of `--store` on the next launch. Check task counts, held costs, group members and actual balances before approving work. A healthy snapshot can still predate real spending.

To recover a copy from another trusted device, place its complete, originally named directory under the private `.snapshots/` directory of a separate workspace. Keep directories owner-only on a local Linux filesystem. Use **Check workspace** and verify the copy. A local copy on the same drive cannot protect against losing that drive.

## Consistency and limits

- The native CLI stages a locked backup. The dashboard then acquires the same lock and checks all task and ledger file identities against the pre-backup scan. A concurrent native update aborts the capture. Dashboard settings are copied while the lock is held.
- A SHA-256 manifest records each file. The directory name includes a digest of the manifest. Verification independently enumerates allowed files and checks their contents before and after replay. This detects accidental edits, missing files and same-size replacements. Anyone who controls the store can replace the entire snapshot and its name. Keep an independent trusted copy.
- The adapter accepts only its own snapshot names, rejects linked or unexpected snapshot files, and publishes a restore only in a new directory. Workspace parents and operating-system access must remain trusted.
- Dashboard backup payloads are bounded to 64 MiB and 4,096 files. Current dashboard limits also apply to live task files. A timeout can leave a finished backup. Check the list before retrying.
- CLI `backup` and `restore` cover native records. For complete dashboard recovery, use this workflow. Do not restore an individual task or split a shared budget from its member histories.

Run `python3 -B dashboard/test_recovery.py -v` with both local engines built. The tests use disposable workspaces, including mixed-engine recovery after damage.
