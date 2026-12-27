#!/usr/bin/env bash
# Arma la carpeta _site con el juego y sus librerías (three.js, MediaPipe, Supabase).
# Uso: bash armar-sitio.sh [carpeta_con_node_modules] [ruta_del_modelo.task]
set -euo pipefail
SRC="${1:-}"; MODEL="${2:-}"
BUILD="$(node -p "require('./app.json').expo.version")-$(date -u +%m%d%H%M)"
if [ -z "$SRC" ]; then
  SRC=/tmp/pium-vendor; mkdir -p "$SRC"
  (cd "$SRC" && npm init -y >/dev/null && npm install --no-audit --no-fund three@0.172.0 @mediapipe/tasks-vision@0.10.21 @supabase/supabase-js@2.121.0 >/dev/null)
fi
NM="$SRC/node_modules"
rm -rf _site && mkdir -p _site/vendor/wasm _site/vendor/jsm/loaders _site/vendor/jsm/utils _site/vendor/jsm/environments _site/armas
for f in index.html estilo.css juego.js; do sed "s/__BUILD__/$BUILD/g" "$f" > "_site/$f"; done
cp "$NM/three/build/three.module.min.js" "$NM/three/build/three.core.min.js" _site/vendor/
J="$NM/three/examples/jsm"
cp "$J/loaders/GLTFLoader.js" _site/vendor/jsm/loaders/ && cp "$J/utils/BufferGeometryUtils.js" _site/vendor/jsm/utils/ && cp "$J/environments/RoomEnvironment.js" _site/vendor/jsm/environments/
if [ -d armas ]; then cp armas/* _site/armas/; else cp a_*.glb t_*.webp _site/armas/; fi   # en el repo van en la raíz
cp "$NM/@mediapipe/tasks-vision/vision_bundle.mjs" _site/vendor/
cp "$NM/@mediapipe/tasks-vision/wasm/"* _site/vendor/wasm/
cp "$NM/@supabase/supabase-js/dist/umd/supabase.js" _site/vendor/
if [ -n "$MODEL" ]; then cp "$MODEL" _site/vendor/pose_landmarker_lite.task
else curl -fsSL -o _site/vendor/pose_landmarker_lite.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task; fi
[ -f icono.png ] && cp icono.png _site/ || true
touch _site/.nojekyll
echo "Sitio listo: build $BUILD"; du -sh _site
