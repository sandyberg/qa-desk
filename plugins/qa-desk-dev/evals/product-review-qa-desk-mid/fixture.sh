#!/bin/bash
# Puts the screenshots and QA Desk's product brief in the workspace. The screenshots are QA Desk as it really was before
# its one human tester reviewed it; the graders are that tester's own complaints.
set -e
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p screens .qa
cp "$HERE"/screens/*.jpg screens/
cp "$HERE"/../product-review-brief.md .qa/product.md
