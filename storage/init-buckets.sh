#!/bin/sh
# Run by the storage-init service (compose.yaml) against the local RustFS server.
# Creates the documents bucket and the tests' "<bucket>-test" bucket if missing,
# and applies cors.json so the frontend can upload from the browser with
# presigned POST. Safe to re-run.
set -eu

for bucket in "$S3_BUCKET" "$S3_BUCKET-test"; do
  aws --endpoint-url http://storage:9000 s3api head-bucket --bucket "$bucket" 2>/dev/null \
    || aws --endpoint-url http://storage:9000 s3api create-bucket --bucket "$bucket"
  aws --endpoint-url http://storage:9000 s3api put-bucket-cors \
    --bucket "$bucket" --cors-configuration file:///cors.json
  echo "ready: $bucket"
done
