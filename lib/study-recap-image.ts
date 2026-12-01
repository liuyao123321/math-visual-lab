import type { StudyRecap } from "./study-recap";

export async function downloadStudyRecapImage(data: StudyRecap, demo: boolean) {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 1125;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法生成图片");
  ctx.fillStyle = "#17362c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#537568";
  ctx.lineWidth = 1;
  ctx.strokeRect(46, 46, 808, 1033);
  ctx.fillStyle = "#bed1bf";
  ctx.font = '24px "Microsoft YaHei", sans-serif';
  ctx.fillText(demo ? "知数实验室 · 示例回顾" : "知数实验室", 86, 119);
  ctx.fillStyle = "#f7f0dc";
  ctx.font = '96px "Songti SC", "SimSun", serif';
  ctx.fillText("学习回顾", 84, 308);
  ctx.fillStyle = "#e9c588";
  ctx.font = "42px Georgia, serif";
  ctx.fillText(`${data.range.start.replaceAll("-", ".")} — ${data.range.end.replaceAll("-", ".")}`, 86, 414);
  ctx.strokeStyle = "#e9c588";
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let x = 0; x < 724; x++) {
    const y = 555 - Math.sin(x / 113) * 30 - x / 13;
    if (x === 0) ctx.moveTo(86 + x, y);
    else ctx.lineTo(86 + x, y);
  }
  ctx.stroke();
  const metrics = [[data.days.length, "有记录的活动日"], [data.related, "收藏或回看的题"], [data.mastered, "其中当前已掌握"]] as const;
  metrics.forEach(([value, label], index) => {
    const x = 86 + 255 * index;
    ctx.fillStyle = "#f7f0dc";
    ctx.font = "70px Georgia, serif";
    ctx.fillText(String(value), x, 702);
    ctx.fillStyle = "#bed1bf";
    ctx.font = '24px "Microsoft YaHei", sans-serif';
    ctx.fillText(label, x, 747);
  });
  ctx.fillStyle = "#bed1bf";
  ctx.font = '22px "Microsoft YaHei", sans-serif';
  ctx.fillText(demo ? "示例数据" : "根据本浏览器当前保留的记录生成", 86, 1005);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("无法生成图片");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${data.range.start}_${data.range.end}-学习回顾${demo ? "-示例" : ""}.png`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
