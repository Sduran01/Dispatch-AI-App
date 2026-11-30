"""Write the API's OpenAPI schema to a file (default: stdout).

Used by the frontend's ``npm run gen:api`` to generate TypeScript types without
running the server:

    uv run python -m scripts.export_openapi ../frontend/openapi.json
"""

import json
import sys

from app.main import app


def main() -> None:
    schema = json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n"
    if len(sys.argv) > 1:
        with open(sys.argv[1], "w", encoding="utf-8") as f:
            f.write(schema)
    else:
        sys.stdout.write(schema)


if __name__ == "__main__":
    main()
