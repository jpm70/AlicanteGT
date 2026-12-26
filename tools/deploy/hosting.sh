#!/usr/bin/env bash
# Publica dist/ en el hosting por FTP cifrado. Sube solo lo que ha cambiado desde la última vez, index.html al final, y borra
# lo que ya no existe. Lo publicado queda apuntado en .publicado.txt: ningún fichero que no esté en esa lista se borra.
# Necesita lftp y las variables FTP_SERVER, FTP_USERNAME, LFTP_PASSWORD y SITIO.
set -euo pipefail
cd "$(dirname "$0")/../.."
LISTA=.publicado.txt
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

ftp() { # ftp minutos fichero_de_órdenes
  { cat <<FIN
set cmd:fail-exit yes
set ftp:ssl-force true
set ftp:ssl-protect-data true
set ssl:verify-certificate yes
set net:timeout 20
set net:max-retries 4
set net:reconnect-interval-base 5
set xfer:use-temp-file yes
set xfer:temp-file-name .subiendo-*
set mirror:set-permissions no
open --env-password -u "$FTP_USERNAME" "$FTP_SERVER"
FIN
    cat "$2"; } > "$T/lftp"
  timeout "$1m" lftp -f "$T/lftp"
}

test -s dist/index.html
grep -q '"/assets/' dist/index.html || { echo "dist/ no está compilado para la raíz del dominio"; exit 1; }
cp tools/deploy/htaccess dist/.htaccess
(cd dist && find . -type f -printf '%P\0' | LC_ALL=C sort -z | xargs -0 sha256sum) > "$T/nueva"

# lo que hay publicado; la primera vez no hay lista
echo "cls -1a" > "$T/o"; ftp 2 "$T/o" > "$T/raiz"
: > "$T/vieja"
if grep -qxF "$LISTA" "$T/raiz"; then echo "get $LISTA -o $T/vieja.bajada" > "$T/o"; ftp 2 "$T/o"; mv "$T/vieja.bajada" "$T/vieja"; fi

LC_ALL=C comm -23 <(LC_ALL=C sort "$T/nueva") <(LC_ALL=C sort "$T/vieja") | cut -c67- > "$T/cambian"
LC_ALL=C comm -13 <(cut -c67- "$T/nueva" | LC_ALL=C sort) <(cut -c67- "$T/vieja" | LC_ALL=C sort) > "$T/sobran"
echo "Cambian $(wc -l < "$T/cambian") de $(wc -l < "$T/nueva") ficheros; sobran $(wc -l < "$T/sobran")"
if [ ! -s "$T/cambian" ] && [ ! -s "$T/sobran" ]; then echo "Nada que publicar"; exit 0; fi

mkdir "$T/subir"
grep -vxF index.html "$T/cambian" > "$T/antes" || true
if [ -s "$T/antes" ]; then
  (cd dist && xargs -d '\n' cp --parents -t "$T/subir" < "$T/antes")
  echo "Subiendo $(du -sh "$T/subir" | cut -f1)"
  echo "mirror -R --parallel=4 --transfer-all $T/subir ." > "$T/o"; ftp 40 "$T/o"
fi
{ echo "put dist/index.html -o index.html"; echo "put $T/nueva -o $LISTA"; } > "$T/o"; ftp 5 "$T/o"
if [ -s "$T/sobran" ]; then
  if grep -qE '(^|/)\.\.(/|$)|^/|"' "$T/sobran"; then echo "La lista del servidor tiene rutas raras: no borro nada"; exit 1; fi
  sed 's/.*/rm -f "&"/' "$T/sobran" > "$T/o"; ftp 5 "$T/o"
fi

# en la web: la portada es la nueva y cada fichero subido llega entero
curl -sS --fail --retry 3 --max-time 30 "$SITIO/" -o "$T/portada"; cmp "$T/portada" dist/index.html
export SITIO
grep -vE '^(\.htaccess|index\.html)$' "$T/cambian" | xargs -r -d '\n' -P 4 -I{} bash -c '
  n=$(curl -sS --fail --retry 3 --max-time 120 "$SITIO/$1?comprueba=$RANDOM" | sha256sum | cut -c-64)
  [ "$n" = "$(sha256sum "dist/$1" | cut -c-64)" ] || { echo "No llega bien: $1"; exit 1; }' _ {}
echo "Publicado y comprobado en $SITIO"
