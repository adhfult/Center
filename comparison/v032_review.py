"""First-attempt collector. Never open the answer key during model inference."""
import argparse
from v031_reference import ROOT, install, load_reference, trial


def main():
    p = argparse.ArgumentParser()
    p.add_argument("engine", choices=["blood", "rust"])
    p.add_argument("version", choices=["v031", "v032", "followup"])
    p.add_argument("first", type=int, choices=[0, 3, 6, 9])
    p.add_argument("--port", type=int, required=True)
    p.add_argument("--send-synthetic", action="store_true", required=True)
    p.add_argument("--pressure", action="store_true")
    args = p.parse_args()
    if not 0 < args.port < 65536:
        p.error("Use a loopback port")
    reference = args.version == "v031"
    first032 = args.version == "v032"
    if args.version == "followup":
        root = ROOT / "target/baseline-v032"
        install(root, trial.V032_RELEASE)
        if args.pressure:
            trial.collect_batch(args.engine, "center-review", args.port, 4, 6 if args.engine == "blood" else 5,
                                trial.V032_RELEASE_KNOWN, root, "v031")
        else:
            trial.collect_batch(args.engine, "center-review", args.port, args.first, args.first + 3,
                                trial.V032_RELEASE, root, "v032")
        return
    load_reference(release=reference, first032=first032)
    if args.pressure:
        if reference:
            p.error("Replay only registered 0.3.2 reviewers")
        trial.collect(args.engine, "center-review", args.port, 4, 6 if args.engine == "blood" else 5,
                      first032=first032)
    else:
        trial.collect(args.engine, "center-review", args.port, args.first, args.first + 3,
                      fresh=True, reference=reference, first032=first032)


if __name__ == "__main__":
    main()
