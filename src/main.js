import { GIFEncoder, quantize, applyPalette } from 'gifenc';

const MAX_SECONDS = 10;

const QUALITY = {
  low: { width: 320, colors: 64 },
  mid: { width: 480, colors: 128 },
  high: { width: 640, colors: 256 },
};

const SMOOTH = {
  low: 8,
  mid: 12,
  high: 18,
};

const fileInput = document.getElementById('file-input');
const uploadSection = document.querySelector('.upload-section');
const fileInfo = document.getElementById('file-info');
const preview = document.getElementById('preview');
const convertBtn = document.getElementById('convert-btn');
const progressWrap = document.getElementById('progress-wrap');
const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');
const downloadLink = document.getElementById('download-link');
const errorMsg = document.getElementById('error-msg');

const qualityEl = document.getElementById('quality');
const smoothEl = document.getElementById('smooth');
const speedEl = document.getElementById('speed');

const durationModal = document.getElementById('duration-modal');
const durationModalDesc = document.getElementById('duration-modal-desc');
const modalContinueBtn = document.getElementById('modal-continue');
const modalReuploadBtn = document.getElementById('modal-reupload');

let currentFile = null;
let previewUrl = null;
let downloadBlobUrl = null;

/** 弹窗打开时待定的文件（未点「继续生成」前不能转换） */
let pendingLongFile = null;
let pendingLongDurationSec = 0;

function hideError() {
  errorMsg.classList.add('hidden');
  errorMsg.textContent = '';
}

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.classList.remove('hidden');
}

function setProgress(p, label) {
  const pct = Math.round((p ?? 0) * 100);
  progressFill.style.width = `${pct}%`;
  progressText.textContent = label ?? `处理中 ${pct}%`;
}

function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    const t = Math.max(0, Math.min(time, Math.max(0, video.duration - 0.001)));
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onErr);
      resolve();
    };
    const onErr = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onErr);
      reject(new Error('无法读取视频画面'));
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onErr, { once: true });
    video.currentTime = t;
  });
}

/**
 * 使用 Canvas 逐帧 + gifenc（纯 JS），不依赖 FFmpeg/WASM，避免 Worker 卡死。
 */
async function encodeVideoToGif(file, options, onProgress) {
  const { quality, smooth, speed } = options;
  const { width: targetW, colors } = QUALITY[quality];
  const fps = SMOOTH[smooth];
  const spd = Number(speed);

  const blobUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = blobUrl;

  await new Promise((resolve, reject) => {
    video.addEventListener('loadedmetadata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('无法加载视频')), {
      once: true,
    });
  });

  try {
    const dur = Math.min(video.duration || MAX_SECONDS, MAX_SECONDS);
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) {
      throw new Error('无法读取视频尺寸');
    }

    let outW = Math.min(targetW, vw);
    let outH = Math.round((outW * vh) / vw);
    outW = Math.max(2, Math.floor(outW / 2) * 2);
    outH = Math.max(2, Math.floor(outH / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建画布');

    const delayMs = 1000 / fps;
    const gif = GIFEncoder();
    const step = spd / fps;
    const totalFrames = Math.max(1, Math.ceil((dur * fps) / spd));

    let t = 0;
    let frameIndex = 0;
    while (t < dur - 1e-6 && frameIndex < 10000) {
      await seekVideo(video, t);
      ctx.drawImage(video, 0, 0, outW, outH);
      const imageData = ctx.getImageData(0, 0, outW, outH);
      const palette = quantize(imageData.data, colors);
      const index = applyPalette(imageData.data, palette);
      gif.writeFrame(index, outW, outH, { delay: delayMs, palette });

      if (onProgress) {
        onProgress((frameIndex + 1) / totalFrames);
      }

      t += step;
      frameIndex += 1;

      if (frameIndex % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    gif.finish();
    const bytes = gif.bytes();
    return new Blob([bytes], { type: 'image/gif' });
  } finally {
    URL.revokeObjectURL(blobUrl);
    video.removeAttribute('src');
  }
}

function resetDownload() {
  if (downloadBlobUrl) {
    URL.revokeObjectURL(downloadBlobUrl);
    downloadBlobUrl = null;
  }
  downloadLink.classList.add('hidden');
  downloadLink.removeAttribute('href');
}

function clearVideoSelection() {
  currentFile = null;
  pendingLongFile = null;
  pendingLongDurationSec = 0;
  convertBtn.disabled = true;
  fileInfo.classList.add('hidden');
  fileInfo.textContent = '';
  preview.classList.add('hidden');
  preview.removeAttribute('src');
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
  fileInput.value = '';
  hideDurationModal();
}

function hideDurationModal() {
  durationModal.classList.add('hidden');
  pendingLongFile = null;
  pendingLongDurationSec = 0;
}

function showDurationModal(file, durationSec) {
  pendingLongFile = file;
  pendingLongDurationSec = durationSec;
  durationModalDesc.textContent = `已选择「${file.name}」，约 ${durationSec.toFixed(1)} 秒，超过 ${MAX_SECONDS} 秒上限。您可以只截取前 ${MAX_SECONDS} 秒生成 GIF，或换一段更短的视频。`;
  durationModal.classList.remove('hidden');
}

function formatFileLine(file, opts) {
  const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
  let line = `${file.name} · ${sizeMb} MB`;
  if (opts.durationSec != null && Number.isFinite(opts.durationSec)) {
    line += ` · 约 ${opts.durationSec.toFixed(1)} 秒`;
  }
  if (opts.truncate) {
    line += `（将只生成前 ${MAX_SECONDS} 秒）`;
  }
  return line;
}

function finalizeAfterMetadata(file, durationSec) {
  hideError();
  resetDownload();
  convertBtn.disabled = true;

  const ok =
    Number.isFinite(durationSec) && durationSec > MAX_SECONDS + 0.05;

  if (ok) {
    showDurationModal(file, durationSec);
    return;
  }

  currentFile = file;
  preview.classList.remove('hidden');
  fileInfo.textContent = formatFileLine(file, {
    durationSec: Number.isFinite(durationSec) ? durationSec : undefined,
    truncate: false,
  });
  fileInfo.classList.remove('hidden');
  convertBtn.disabled = false;
}

function onContinueLongVideo() {
  const file = pendingLongFile;
  if (!file) {
    hideDurationModal();
    return;
  }
  currentFile = file;
  preview.classList.remove('hidden');
  fileInfo.textContent = formatFileLine(file, {
    durationSec: pendingLongDurationSec,
    truncate: true,
  });
  fileInfo.classList.remove('hidden');
  convertBtn.disabled = false;
  hideDurationModal();
}

function onReupload() {
  clearVideoSelection();
  fileInput.click();
}

function setFile(file) {
  if (!file || !file.type.startsWith('video/')) {
    showError('请选择视频文件。');
    return;
  }

  hideDurationModal();

  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
  }
  previewUrl = URL.createObjectURL(file);
  preview.src = previewUrl;
  preview.preload = 'metadata';
  preview.classList.add('hidden');

  currentFile = null;
  convertBtn.disabled = true;
  fileInfo.classList.add('hidden');

  const onMeta = () => {
    preview.removeEventListener('loadedmetadata', onMeta);
    const dur = preview.duration;
    finalizeAfterMetadata(file, dur);
  };

  preview.addEventListener('loadedmetadata', onMeta);

  preview.addEventListener(
    'error',
    () => {
      preview.removeEventListener('loadedmetadata', onMeta);
      showError('无法读取该视频，请尝试换格式或换一段视频。');
    },
    { once: true },
  );
}

fileInput.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (f) setFile(f);
});

uploadSection.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadSection.classList.add('dragover');
});

uploadSection.addEventListener('dragleave', () => {
  uploadSection.classList.remove('dragover');
});

uploadSection.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadSection.classList.remove('dragover');
  const f = e.dataTransfer.files?.[0];
  if (f) setFile(f);
});

modalContinueBtn.addEventListener('click', onContinueLongVideo);
modalReuploadBtn.addEventListener('click', onReupload);

convertBtn.addEventListener('click', async () => {
  if (!currentFile) return;

  hideError();
  resetDownload();
  convertBtn.disabled = true;
  progressWrap.classList.remove('hidden');
  setProgress(0, '正在生成 GIF…');

  try {
    const blob = await encodeVideoToGif(
      currentFile,
      {
        quality: qualityEl.value,
        smooth: smoothEl.value,
        speed: speedEl.value,
      },
      (p) => {
        setProgress(p * 0.98, `生成中 ${Math.round(p * 100)}%`);
      },
    );

    downloadBlobUrl = URL.createObjectURL(blob);
    downloadLink.href = downloadBlobUrl;
    downloadLink.download =
      (currentFile.name.replace(/\.[^.]+$/, '') || 'output') + '.gif';
    downloadLink.classList.remove('hidden');

    setProgress(1, '完成');
  } catch (err) {
    console.error(err);
    showError(err?.message || '转换失败，请换一段视频或稍后再试。');
    setProgress(0, '');
  } finally {
    convertBtn.disabled = false;
    progressWrap.classList.add('hidden');
    progressFill.style.width = '0%';
  }
});
