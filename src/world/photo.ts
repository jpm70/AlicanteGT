import * as THREE from 'three';

/**
 * Fotos aéreas de las zonas. Con el cargador de Three, el navegador las descomprime al subirlas a la gráfica, en mitad de un fotograma: unos 50 ms parado cada vez que entraba una zona
 * nueva. Aquí se descomprimen en otro hilo y subirlas cuesta unos 6. No van volteadas como las de Three: la primera fila de la imagen es v = 0.
 */
const RAW: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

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
  const b = await createImageBitmap(t.userData.file as Blob, RAW);
  drop(t);
  t.image = b; t.needsUpdate = true;
  t.onUpdate = () => drop(t);
}

function drop(t: THREE.Texture) { (t.image as ImageBitmap | null | undefined)?.close(); t.image = null; }
