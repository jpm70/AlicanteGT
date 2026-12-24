import * as THREE from 'three';

/**
 * Fotos aéreas de las zonas. Con el cargador de Three, el navegador las descomprime al subirlas a la gráfica, en mitad de un fotograma: unos 50 ms parado cada vez que entraba una zona
 * nueva. Aquí se descomprimen en otro hilo y subirlas cuesta unos 6. No van volteadas como las de Three: la primera fila de la imagen es v = 0.
 */
const RAW: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

/**
 * Firefox hace createImageBitmap en el hilo del juego (40 ms parado por foto, también desde un Worker); con ImageDecoder, en otro, y la foto queda idéntica. En los demás, al revés: Chrome ya
 * la descomprime aparte y lo que devuelve ImageDecoder le cuesta a la gráfica siete veces más.
 */
async function decode(file: Blob): Promise<ImageBitmap | VideoFrame> {
  if (typeof ImageDecoder !== 'undefined' && /Gecko\/\d/.test(navigator.userAgent)) {
    const d = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type || 'image/jpeg', colorSpaceConversion: 'none' });
    try { const f = (await d.decode()).image; return Object.assign(f, { width: f.displayWidth, height: f.displayHeight }); }      // Three calcula los niveles con width y height, que un VideoFrame no tiene: sin ellos la foto no llegaba a la gráfica
    catch { /* que lo intente como los demás */ } finally { d.close(); }
  }
  return createImageBitmap(file, RAW);
}

export async function loadPhoto(url: string): Promise<THREE.Texture> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const t = new THREE.Texture();
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = false;
  t.userData.file = await r.blob();
  t.addEventListener('dispose', () => drop(t));
  await unpackPhoto(t);
  return t;
}

/** Descomprime la foto para subirla. En cuanto está en la gráfica se suelta la copia sin comprimir (hasta 16 MB por zona); si la gráfica se reinicia y la pierde, hay que volver a llamarla. */
export async function unpackPhoto(t: THREE.Texture): Promise<void> {
  const b = await decode(t.userData.file as Blob);
  drop(t);
  t.image = b; t.needsUpdate = true;
  t.onUpdate = () => drop(t);
}

function drop(t: THREE.Texture) { (t.image as ImageBitmap | VideoFrame | null | undefined)?.close(); t.image = null; }
