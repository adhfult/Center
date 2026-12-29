# Center for Linux

Open a terminal in this extracted directory. With Python 3.10+ installed, run

```bash
python3 -B dashboard/server.py --demo
```

Open [Center](http://127.0.0.1:4317/) on the same machine. The demo uses Blood with disposable data. Ctrl+C stops the demo. For persistent tasks use `python3 -B dashboard/server.py --store .center`. Add `--backend rust` to choose Rust. Reload the page whenever you restart the server.

To check this extracted kit before opening your own workspace, run `python3 -B dashboard/verify_kit.py`. The check runs offline in a temporary folder. Both engines take turns approving a synthetic request, settling 37¢, denying a request above the remaining limit and detecting an older backup.

Explore **Today**, **Projects**, **Budgets** and **Task guide** in the demo. Follow the [workspace guide](docs/workspace.md) to replay an alternative decision. For persistent work, use **Workspace settings → Backups and recovery**. See the [upgrade guide](docs/upgrade.md) before opening a workspace with older shared budgets.

Keep the port private. Local processes can read and change the workspace. Review the [dashboard guide](docs/dashboard.md) and [security model](docs/security.md) before recording your own work. Development instructions apply to the separate source checkout.
