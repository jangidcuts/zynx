import React, { useEffect, useState } from "react";

const cache = {};

function buildLogoVariant(targetMode, variant) {
  const key = `${targetMode}_${variant}`;
  if (cache[key]) return Promise.resolve(cache[key]);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const scale = Math.min(1, 360 / Math.max(1, img.naturalWidth));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;

        let minX = canvas.width,
          minY = canvas.height,
          maxX = 0,
          maxY = 0;
        let markMaxX = 0;
        const markScanLimit = Math.floor(canvas.width * 0.28);

        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const idx = (y * canvas.width + x) * 4;
            const lum = (d[idx] + d[idx + 1] + d[idx + 2]) / 3;
            let alpha = 0;
            if (lum < 190) {
              alpha = Math.min(255, Math.max(0, Math.round(((190 - lum) / 145) * 255)));
            }
            if (alpha > 10) {
              if (x < minX) minX = x;
              if (y < minY) minY = y;
              if (x > maxX) maxX = x;
              if (y > maxY) maxY = y;
              if (x < markScanLimit && x > markMaxX) markMaxX = x;
            }
            if (targetMode === "light") {
              if (x < markScanLimit) {
                d[idx] = 18;
                d[idx + 1] = 52;
                d[idx + 2] = 153;
              } else {
                d[idx] = 0;
                d[idx + 1] = 7;
                d[idx + 2] = 45;
              }
            } else {
              d[idx] = 221;
              d[idx + 1] = 226;
              d[idx + 2] = 246;
            }
            d[idx + 3] = alpha;
          }
        }
        ctx.putImageData(imgData, 0, 0);

        const fw = Math.max(1, maxX - minX + 1);
        const fh = Math.max(1, maxY - minY + 1);
        const fullCanvas = document.createElement("canvas");
        fullCanvas.width = fw;
        fullCanvas.height = fh;
        fullCanvas.getContext("2d").drawImage(canvas, minX, minY, fw, fh, 0, 0, fw, fh);
        cache[`${targetMode}_full`] = fullCanvas.toDataURL("image/png");

        const mw = Math.max(1, markMaxX - minX + 1);
        const markCanvas = document.createElement("canvas");
        markCanvas.width = mw;
        markCanvas.height = fh;
        markCanvas.getContext("2d").drawImage(canvas, minX, minY, mw, fh, 0, 0, mw, fh);
        cache[`${targetMode}_mark`] = markCanvas.toDataURL("image/png");

        resolve(cache[key]);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = "/zynx-source.webp";
  });
}

export function ZynxLoader({ sizeClass = "w-5 h-5", theme = "dark" }) {
  const color = theme === "light" ? "#123499" : "#DDE2F6";
  return (
    <svg
      className={`${sizeClass} animate-spin shrink-0`}
      style={{ animationDuration: "1.6s" }}
      viewBox="0 0 100 100"
      fill="none"
      aria-label="Loading"
    >
      <g transform="translate(50 50) scale(0.68) rotate(45) translate(-50 -50)">
        <path d="M0 0 H30 V70 H58 V100 H0 Z" fill={color} />
        <path d="M42 0 H100 V100 H70 V30 H42 Z" fill={color} opacity="0.72" />
      </g>
    </svg>
  );
}

export default function ZynxLogo({ variant = "full", theme = "dark", className = "h-8" }) {
  const [src, setSrc] = useState(cache[`${theme}_${variant}`] || null);

  useEffect(() => {
    let active = true;
    buildLogoVariant(theme, variant).then((res) => {
      if (active && res) setSrc(res);
    });
    return () => {
      active = false;
    };
  }, [theme, variant]);

  if (src) {
    return (
      <img
        src={src}
        alt="Zynx Ai"
        className={`${className} w-auto object-contain select-none pointer-events-none`}
      />
    );
  }

  const markColor = theme === "light" ? "#123499" : "#DDE2F6";
  const textColor = theme === "light" ? "#00072D" : "#DDE2F6";

  return (
    <span className="inline-flex items-center gap-2 select-none pointer-events-none">
      <svg className="h-[1em] w-[1em]" style={{ fontSize: "1.6em" }} viewBox="0 0 100 100" fill="none">
        <g transform="translate(50 50) scale(0.68) rotate(45) translate(-50 -50)">
          <path d="M0 0 H30 V70 H58 V100 H0 Z" fill={markColor} />
          <path d="M42 0 H100 V100 H70 V30 H42 Z" fill={markColor} />
        </g>
      </svg>
      {variant !== "mark" && (
        <span className="font-display font-bold tracking-tight" style={{ color: textColor }}>
          Zynx Ai
        </span>
      )}
    </span>
  );
}
