export const acceptedQuestionImages = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const maxQuestionImageBytes = 8 * 1024 * 1024;

export type PhotoPoint = { x: number; y: number };
export type PhotoSelection = { left: number; top: number; right: number; bottom: number };

export function photoSelection(start: PhotoPoint, end: PhotoPoint): PhotoSelection {
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  return {
    left: clamp(Math.min(start.x, end.x)), top: clamp(Math.min(start.y, end.y)),
    right: clamp(Math.max(start.x, end.x)), bottom: clamp(Math.max(start.y, end.y)),
  };
}

export function photoCropPixels(selection: PhotoSelection, width: number, height: number) {
  const x = Math.floor(selection.left * width), y = Math.floor(selection.top * height);
  return { x, y, width: Math.ceil(selection.right * width) - x, height: Math.ceil(selection.bottom * height) - y };
}

function decodeQuestionImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("浏览器无法打开这张图片，请转存为 JPG 或 PNG 后重试。"));
    image.src = src;
  });
}

export async function cropQuestionPhoto(src: string, selection: PhotoSelection) {
  const image = await decodeQuestionImage(src);
  const rect = photoCropPixels(selection, image.naturalWidth, image.naturalHeight);
  if (rect.width < 1 || rect.height < 1) throw new Error("框选范围太小，请重新拖出一个矩形。");
  const scale = Math.min(1, 2400 / Math.max(rect.width, rect.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(rect.width * scale));
  canvas.height = Math.max(1, Math.round(rect.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法处理图片，请重试或换一张照片。");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const base64 = dataUrl.split(",")[1];
  if (!dataUrl.startsWith("data:image/jpeg;base64,") || !base64) throw new Error("图片处理失败，请重试。");
  const size = Math.floor(base64.length * 3 / 4) - (base64.match(/=+$/)?.[0].length ?? 0);
  if (size > maxQuestionImageBytes) throw new Error("处理后的图片超过 8 MB，请缩小框选范围。");
  return { dataUrl, size };
}

export async function convertQuestionPhoto(file: File) {
  if (file.size === 0 || file.size > 30 * 1024 * 1024) throw new Error("照片过大或为空，请选择 30 MB 以内的有效照片。");
  const url = URL.createObjectURL(file);
  try {
    return await cropQuestionPhoto(url, { left: 0, top: 0, right: 1, bottom: 1 });
  } finally {
    URL.revokeObjectURL(url);
  }
}
function questionImageType(file: File) {
  if (file.type) return file.type.toLowerCase();
  const extension = file.name.split(".").pop()?.toLowerCase();
  return ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" } as Record<string, string>)[extension ?? ""] ?? "";
}
export function validateQuestionPhoto(file: File) {
  if (!acceptedQuestionImages.includes(questionImageType(file)) || file.size > maxQuestionImageBytes || file.size === 0) {
    throw new Error("请选择 JPG、PNG、WebP 或 GIF 图片，大小为 1 字节至 8 MB。");
  }
}
export function readQuestionPhoto(file: File): Promise<string> {
  validateQuestionPhoto(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string" || !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.test(reader.result)) {
        reject(new Error("图片读取结果无效，请重新选择图片。")); return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error("图片读取失败，请重新选择或手动输入。"));
    reader.onabort = () => reject(new Error("图片读取已取消，请重新选择。"));
    reader.readAsDataURL(file.type ? file : file.slice(0, file.size, questionImageType(file)));
  });
}
