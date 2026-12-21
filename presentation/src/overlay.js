function drawPortrait(canvas, line) {
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = 72;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = "#1a1424";
  ctx.beginPath();
  ctx.arc(36, 36, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = line.accent;
  ctx.beginPath();
  ctx.ellipse(36, 58, 22, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f3d2b8";
  ctx.beginPath();
  ctx.arc(36, 34, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = line.hair;
  ctx.beginPath();
  ctx.ellipse(36, 24, 17, 12, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#2a211c";
  const eyeY = line.reaction === "吃驚" || line.reaction === "急著跟上" ? 33 : 35;
  ctx.beginPath();
  ctx.arc(30, eyeY, 1.8, 0, Math.PI * 2);
  ctx.arc(42, eyeY, 1.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#2a211c";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (line.reaction === "唱反調" || line.reaction === "先看風險") {
    ctx.moveTo(31, 43);
    ctx.lineTo(41, 42);
  } else if (line.reaction === "想再確認" || line.reaction === "先等一下") {
    ctx.arc(36, 42, 3.2, 0.15, Math.PI - 0.15);
  } else {
    ctx.arc(36, 41, 4, 0.2, Math.PI - 0.2);
  }
  ctx.stroke();
}

export function createDialogueOverlay(root) {
  const portrait = root.querySelector("[data-portrait]");
  const nameEl = root.querySelector("[data-speaker]");
  const reactionEl = root.querySelector("[data-reaction]");
  const textEl = root.querySelector("[data-line]");

  function hide() {
    root.hidden = true;
    root.classList.remove("is-visible");
  }

  function show(line) {
    if (!line) {
      hide();
      return;
    }
    nameEl.textContent = line.speakerName;
    reactionEl.textContent = line.reaction;
    textEl.textContent = line.text;
    root.style.setProperty("--speaker-accent", line.accent);
    drawPortrait(portrait, line);
    root.hidden = false;
    root.classList.add("is-visible");
  }

  hide();
  return { show, hide };
}
