# Extraction evaluation data (local only)

Put real rate confirmations here (PDF, JPEG, or PNG). Everything in this folder
except this README is git-ignored: the files and their expected answers contain
real business data and must never be committed.

- `*.pdf`, `*.jpg`, `*.png`: rate confirmations (redact anything you prefer not to keep).
- `expected.json`: the correct answer for each file, written together during review.

Run the evaluation (calls the OpenAI API; costs a few cents):

    uv run python -m evals.extraction
