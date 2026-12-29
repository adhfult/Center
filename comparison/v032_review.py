"""First-attempt collector. Never open the answer key during model inference."""
import argparse
from v031_reference import load_reference, trial


def main():
    p = argparse.ArgumentParser()
    p.add_argument("engine", choices=["blood", "rust"])
    p.add_argument("version", choices=["v031", "v032"])
    p.add_argument("first", type=int, choices=[0, 3, 6, 9])
    p.add_argument("--port", type=int, required=True)
    p.add_argument("--send-synthetic", action="store_true", required=True)
    args = p.parse_args()
    if not 0 < args.port < 65536:
        p.error("Use a loopback port")
    reference = args.version == "v031"
    if reference:
        load_reference(release=True)
    trial.collect(args.engine, "center-review", args.port, args.first, args.first + 3,
                  fresh=True, reference=reference)


if __name__ == "__main__":
    main()
