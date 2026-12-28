// A 58 mm thermal printer has about 384 addressable dots across the paper.
// Keep the image in 1-bit form: no original photo, URL, SVG or large upload is necessary.
export const THERMAL_WIDTH = 384;
export const THERMAL_MAX_HEIGHT = 1152;
export const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024;

export function fitThermalDimensions(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error('Görsel boyutu geçersiz.');
  }
  const scale = Math.min(THERMAL_WIDTH / width, THERMAL_MAX_HEIGHT / height);
  return {
    width: Math.max(1, Math.min(THERMAL_WIDTH, Math.round(width * scale))),
    height: Math.max(1, Math.min(THERMAL_MAX_HEIGHT, Math.round(height * scale))),
  };
}

// Separable box blur with edge clamping for pencil-style color dodge.
function boxBlur(input, width, height, radius) {
  const horizontal = new Float32Array(input.length);
  const output = new Float32Array(input.length);
  const span = 2 * radius + 1;
  const clamp = (value, max) => Math.max(0, Math.min(max, value));
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += input[row + clamp(k, width - 1)];
    for (let x = 0; x < width; x++) {
      horizontal[row + x] = sum / span;
      sum += input[row + clamp(x + radius + 1, width - 1)] - input[row + clamp(x - radius, width - 1)];
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += horizontal[clamp(k, height - 1) * width + x];
    for (let y = 0; y < height; y++) {
      output[y * width + x] = sum / span;
      sum += horizontal[clamp(y + radius + 1, height - 1) * width + x] - horizontal[clamp(y - radius, height - 1) * width + x];
    }
  }
  return output;
}

export function createThermalSketch(rgba, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || width > THERMAL_WIDTH ||
      height < 1 || height > THERMAL_MAX_HEIGHT || rgba.length !== width * height * 4) {
    throw new Error('Görsel boyutu geçersiz.');
  }
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const offset = i * 4;
    const alpha = rgba[offset + 3] / 255;
    gray[i] = (rgba[offset] * 0.2126 + rgba[offset + 1] * 0.7152 + rgba[offset + 2] * 0.0722) * alpha + 255 * (1 - alpha);
  }
  const blurred = boxBlur(gray, width, height, 4);
  const values = new Float32Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    // Light paper, emphasized shadows and dark contours. Soft tonal hatching
    // keeps faces and shapes recognizable without filling the receipt with black.
    const dodge = Math.min(255, (gray[i] + 1) / (blurred[i] + 1) * 255);
    const tone = 255 - (255 - gray[i]) * 0.52;
    const edge = Math.max(0, blurred[i] - gray[i]);
    values[i] = Math.max(0, Math.min(255, dodge * 0.76 + tone * 0.24 - edge * 1.55));
  }
  const rowBytes = Math.ceil(width / 8);
  const bits = new Uint8Array(rowBytes * height);
  // Serpentine Floyd–Steinberg: real black/white pixels, no grayscale driver guessing.
  const add = (x, y, value) => {
    if (x >= 0 && x < width && y < height) values[y * width + x] += value;
  };
  for (let y = 0; y < height; y++) {
    const direction = y % 2 === 0 ? 1 : -1;
    for (let step = 0; step < width; step++) {
      const x = direction === 1 ? step : width - 1 - step;
      const i = y * width + x;
      const value = Math.max(0, Math.min(255, values[i]));
      const black = value < 128;
      if (black) bits[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
      const error = value - (black ? 0 : 255);
      add(x + direction, y, error * 7 / 16);
      add(x - direction, y + 1, error * 3 / 16);
      add(x, y + 1, error * 5 / 16);
      add(x + direction, y + 1, error / 16);
    }
  }
  return bits;
}

export function unpackThermalSketch(bits, width, height) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const stride = Math.ceil(width / 8);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = bits[y * stride + (x >> 3)] & (0x80 >> (x & 7)) ? 0 : 255;
      const off = (y * width + x) * 4;
      rgba[off] = rgba[off + 1] = rgba[off + 2] = color;
      rgba[off + 3] = 255;
    }
  }
  return rgba;
}

export async function prepareThermalImage(file) {
  if (!file || file.size < 1) throw new Error('Bir görsel seçin.');
  if (file.size > MAX_IMAGE_FILE_BYTES) throw new Error('En fazla 25 MB boyutunda bir görsel seçin.');
  if (file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name || '')) {
    throw new Error('JPG, PNG, WEBP veya telefonunuzdaki bir fotoğrafı seçin.');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Görsel açılamadı. JPG veya PNG olarak tekrar seçin.'));
      image.src = url;
    });
    const { width, height } = fitThermalDimensions(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Bu cihaz görseli hazırlayamadı.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
    const bits = createThermalSketch(ctx.getImageData(0, 0, width, height).data, width, height);
    ctx.putImageData(new ImageData(unpackThermalSketch(bits, width, height), width, height), 0, 0);
    // Maximum length of the binary string is ~55 KiB. Chunk to avoid argument limits on iOS.
    let binary = '';
    for (let i = 0; i < bits.length; i += 8192) binary += String.fromCharCode(...bits.subarray(i, i + 8192));
    return { width, height, bits: btoa(binary), preview: canvas.toDataURL('image/png') };
  } finally {
    URL.revokeObjectURL(url);
  }
}
