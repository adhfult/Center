# Center 0.3.5 for Linux

[Reviewer decisions and navigation under load](docs/v035.md)

[Review accuracy, limitations and navigation results](docs/v034.md)

[0.3.3 results](docs/v033.md)

[Local model limits and navigation results](docs/v032.md)

[What changed in proposal review and large workspaces](docs/v031.md)

[Review a proposal, understand costs and compare backups](docs/v03.md)

[Incremental refresh and reviewer results](docs/v022.md)

[Performance, model limitations and versioned forecasts](docs/v021.md)

[Daily briefing, route comparisons, project costs and independent review](docs/v02.md)

Open a terminal in this extracted directory. With Python 3.10+ installed, run

```bash
python3 -B dashboard/server.py --demo
```

Open [Center](http://127.0.0.1:4317/) on the same machine. The demo uses Blood with disposable data. Ctrl+C stops the demo. For persistent tasks use `python3 -B dashboard/server.py --store .center`. Add `--backend rust` to choose Rust. Reload the page whenever you restart the server.

To check this extracted kit before opening your own workspace, run `python3 -B dashboard/verify_kit.py`. The check runs offline in a temporary folder. Both engines take turns approving a synthetic request, settling 37¢, denying a request above the remaining limit, comparing passages offline and detecting an older backup.

Explore **Today**, **Projects**, **Budgets** and **Task guide** in the demo. Follow the [workspace guide](docs/workspace.md) to replay an alternative decision. For persistent work, use **Workspace settings → Backups and recovery**. See the [upgrade guide](docs/upgrade.md) before opening a workspace with older shared budgets.

Keep the port private. Local processes can read and change the workspace. Review the [dashboard guide](docs/dashboard.md) and [security model](docs/security.md) before recording your own work. Development instructions apply to the separate source checkout.
