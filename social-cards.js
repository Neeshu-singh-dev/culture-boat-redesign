const cardMotion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
const rippleCanvas = document.createElement('canvas');
rippleCanvas.className = 'social-ripple';
rippleCanvas.setAttribute('aria-hidden', 'true');

function createRippleRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;

  const sources = [
    [gl.VERTEX_SHADER, 'attribute vec2 vertex; varying vec2 uv; void main() { uv = vertex * .5 + .5; gl_Position = vec4(vertex, 0., 1.); }'],
    [gl.FRAGMENT_SHADER, `
      precision mediump float;
      varying vec2 uv;
      uniform sampler2D cardImage;
      uniform vec3 waves[2];
      uniform float aspect;

      void main() {
        vec2 proportions = vec2(aspect, 1.);
        vec2 displacement = vec2(0.);
        for (int i = 0; i < 2; i++) {
          vec2 delta = (uv - waves[i].xy) * proportions;
          float age = waves[i].z;
          float distance = length(delta);
          float ring = distance - age * .23;
          float envelope = exp(-abs(ring) * 31.) * max(0., 1. - age / .8);
          envelope *= smoothstep(0., .08, age);
          displacement += delta / max(distance, .01) * sin(ring * 65.) * envelope * .014;
        }
        vec2 position = uv + displacement / proportions;
        gl_FragColor = texture2D(cardImage, clamp(position, 0., 1.));
      }`],
  ];
  const program = gl.createProgram();
  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const vertices = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const vertex = gl.getAttribLocation(program, 'vertex');
  gl.enableVertexAttribArray(vertex);
  gl.vertexAttribPointer(vertex, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const waves = gl.getUniformLocation(program, 'waves[0]');
  const aspect = gl.getUniformLocation(program, 'aspect');
  return {
    upload(image) {
      canvas.width = image.width;
      canvas.height = image.height;
      gl.viewport(0, 0, image.width, image.height);
      gl.uniform1f(aspect, image.width / image.height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    },
    draw(values) {
      gl.uniform3fv(waves, values);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

function captureCard(card, photo, bounds) {
  const image = document.createElement('canvas');
  const resolution = Math.min(devicePixelRatio, 640 / bounds.width, 800 / bounds.height);
  image.width = Math.round(bounds.width * resolution);
  image.height = Math.round(bounds.height * resolution);
  const context = image.getContext('2d');
  context.scale(image.width / bounds.width, image.height / bounds.height);

  const scale = Math.max(bounds.width / photo.naturalWidth, bounds.height / photo.naturalHeight);
  const width = photo.naturalWidth * scale;
  const height = photo.naturalHeight * scale;
  context.drawImage(photo, (bounds.width - width) / 2, (bounds.height - height) / 2, width, height);
  const gradient = context.createLinearGradient(0, 0, 0, bounds.height);
  gradient.addColorStop(.35, 'transparent');
  gradient.addColorStop(.72, 'rgba(16, 34, 51, .72)');
  gradient.addColorStop(1, '#102233');
  context.fillStyle = gradient;
  context.fillRect(0, 0, bounds.width, bounds.height);

  for (const element of card.querySelectorAll('.social-card-copy > *')) {
    const style = getComputedStyle(element);
    const text = element.firstChild;
    const range = document.createRange();
    const lines = new Map();
    for (const word of text.textContent.matchAll(/\S+/g)) {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      const rect = range.getBoundingClientRect();
      const line = lines.get(rect.top);
      if (line) line.text += ' ' + word[0];
      else lines.set(rect.top, { x: rect.left, height: rect.height, text: word[0] });
    }

    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    context.fillStyle = style.color;
    context.textBaseline = 'alphabetic';
    const metrics = context.measureText('Ag');
    for (const [top, line] of lines) {
      const baseline = top - bounds.top + (line.height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
      context.fillText(line.text, line.x - bounds.left, baseline);
    }
  }
  return image;
}

let renderer;
let activeCard;
let frame = 0;
let uploadedImage;
let lastWave = -Infinity;
const waves = [];
const waveValues = new Float32Array(6);
const cardImages = new WeakMap();

function stopRipple() {
  cancelAnimationFrame(frame);
  frame = 0;
  rippleCanvas.remove();
  activeCard = null;
  waves.length = 0;
  lastWave = -Infinity;
}

function drawRipple(now) {
  while (waves.length && now - waves[0].start >= 800) waves.shift();
  if (!waves.length || !cardMotion.matches || document.hidden) {
    stopRipple();
    return;
  }
  waveValues.fill(0);
  waveValues[2] = waveValues[5] = 1;
  waves.forEach((wave, index) => {
    waveValues.set([wave.x, wave.y, Math.max(0, (now - wave.start) / 1000)], index * 3);
  });
  renderer.draw(waveValues);
  frame = requestAnimationFrame(drawRipple);
}

document.querySelectorAll('.social-card').forEach((card) => {
  const media = card.querySelector('.social-card-media');
  const photo = media.querySelector('img');
  card.addEventListener('pointermove', (event) => {
    if (!cardMotion.matches || event.pointerType !== 'mouse' || !photo.naturalWidth || document.fonts.status !== 'loaded') return;
    const now = performance.now();
    if (activeCard === card && now - lastWave < 360) return;

    const bounds = media.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    renderer ??= createRippleRenderer(rippleCanvas) ?? false;
    if (!renderer) return;
    if (activeCard !== card) {
      stopRipple();
      activeCard = card;
      let saved = cardImages.get(card);
      const key = [bounds.width, bounds.height, devicePixelRatio, photo.currentSrc].join('|');
      if (saved?.key !== key) {
        saved = { key, image: captureCard(card, photo, bounds) };
        cardImages.set(card, saved);
      }
      if (uploadedImage !== saved.image) {
        renderer.upload(saved.image);
        uploadedImage = saved.image;
      }
      card.append(rippleCanvas);
    }
    if (waves.length === 2) waves.shift();
    waves.push({ x: (event.clientX - bounds.left) / bounds.width, y: 1 - (event.clientY - bounds.top) / bounds.height, start: now });
    lastWave = now;
    if (!frame) drawRipple(now);
  }, { passive: true });
  card.addEventListener('pointerleave', () => {
    if (activeCard === card) stopRipple();
  });
});
cardMotion.addEventListener('change', stopRipple);
window.addEventListener('resize', stopRipple);
document.addEventListener('visibilitychange', stopRipple);
rippleCanvas.addEventListener('webglcontextlost', () => {
  stopRipple();
  renderer = false;
});
