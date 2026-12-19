#!/bin/bash
# FBX -> GLB for every avatar in art-src/rocketbox/needed.json (Blender headless, 6 parallel), then WebP + meshopt -> ui/public/assets/characters/avatars
set -e
ROOT=$(cd "$(dirname "$0")/../.." && pwd); SRC=$ROOT/art-src/rocketbox
BLENDER=${BLENDER:-/tmp/claude-1001/s/815554959552/scratchpad/assets-research/blender/blender}
rm -rf $SRC/raw; mkdir -p $SRC/raw
python3 -c "import json;print('\n'.join('$SRC/avatars/'+n for n in json.load(open('$SRC/needed.json'))))" | xargs -P 3 -n 12 $BLENDER -b -P $ROOT/scripts/art/rb_avatar.py -- $SRC/raw > $SRC/blender.log 2>&1
(cd $ROOT/art-src && node ../scripts/art/rb_post.mjs rocketbox/raw $ROOT/ui/public/assets/characters/avatars)
