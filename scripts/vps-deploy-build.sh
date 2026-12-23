#!/usr/bin/env bash
set -euo pipefail

echo 'Retired legacy PM2 deployment path. Use deploy/vps/deploy-release.sh with the reviewed release and private environment file; see docs/DEPLOY_VPS.md. No remote action was started.' >&2
exit 1
