export function getFrame(atlas, name) {
  const frame = atlas.frames?.[name];
  if (!frame) throw new Error(`Atlas frame not found: ${name}`);
  return frame;
}

export function drawFrame(ctx, image, frame, x, y, width = frame.w, height = frame.h) {
  if (!image?.complete || !frame || frame.w <= 0 || frame.h <= 0) return false;
  ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h, x, y, width, height);
  return true;
}
