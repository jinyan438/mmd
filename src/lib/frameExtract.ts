import { api } from "./api";
import type { AssetRecord } from "../shared/types";

export async function probeFileMetadata(
  file: File
): Promise<{ width?: number; height?: number; durationSec?: number }> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("image/")) {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () =>
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => resolve({});
        img.src = url;
      });
    }
    if (file.type.startsWith("video/")) {
      return await new Promise((resolve) => {
        const vid = document.createElement("video");
        vid.preload = "metadata";
        vid.onloadedmetadata = () =>
          resolve({
            width: vid.videoWidth || undefined,
            height: vid.videoHeight || undefined,
            durationSec: Number.isFinite(vid.duration)
              ? Number(vid.duration.toFixed(2))
              : undefined,
          });
        vid.onerror = () => resolve({});
        vid.src = url;
      });
    }
    if (file.type.startsWith("audio/")) {
      return await new Promise((resolve) => {
        const aud = document.createElement("audio");
        aud.preload = "metadata";
        aud.onloadedmetadata = () =>
          resolve({
            durationSec: Number.isFinite(aud.duration)
              ? Number(aud.duration.toFixed(2))
              : undefined,
          });
        aud.onerror = () => resolve({});
        aud.src = url;
      });
    }
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractVideoFrame(
  videoEl: HTMLVideoElement,
  targetTimeSec: number,
  labelPrefix = "frame"
): Promise<AssetRecord> {
  if (!videoEl.videoWidth || !videoEl.videoHeight) {
    throw new Error("视频尚未加载完成，无法截帧");
  }
  const duration = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
  const clampedTime = Math.max(
    0,
    Math.min(targetTimeSec, Math.max(0, duration - 0.04))
  );

  if (Math.abs(videoEl.currentTime - clampedTime) > 0.02) {
    await new Promise<void>((resolve, reject) => {
      const onSeeked = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error("视频定位失败"));
      };
      const cleanup = () => {
        videoEl.removeEventListener("seeked", onSeeked);
        videoEl.removeEventListener("error", onError);
      };
      videoEl.addEventListener("seeked", onSeeked);
      videoEl.addEventListener("error", onError);
      videoEl.currentTime = clampedTime;
    });
  }

  const canvas = document.createElement("canvas");
  canvas.width = videoEl.videoWidth;
  canvas.height = videoEl.videoHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("无法创建 Canvas 上下文");
  }
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/png");
  const stamp = clampedTime.toFixed(2).replace(".", "_");
  return api.uploadDataUrl(
    dataUrl,
    `${labelPrefix}_${stamp}s.png`,
    canvas.width,
    canvas.height
  );
}
