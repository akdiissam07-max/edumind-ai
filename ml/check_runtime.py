"""Check that the installed Python can load the production ML dependencies."""
import json
import sys


def main():
    try:
        import engine  # Loads the same native modules as the worker.
    except (ImportError, OSError) as error:
        print(f"Import du moteur ML impossible ({type(error).__name__}): {error}", file=sys.stderr)
        return 1
    from importlib.metadata import version

    print(json.dumps({
        "ml_ready": True,
        "python": sys.version.split()[0],
        "dependencies": {name: version(name) for name in ("numpy", "scikit-learn", "Pillow", "joblib")},
    }))
    return 0


if __name__ == "__main__":
    sys.exit(main())
