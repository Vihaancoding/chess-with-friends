// The free commentator for the clip maker: Kokoro, an open-source voice model (Apache 2.0), run in this browser.
// No API key. The model (about 90 MB) downloads once from Hugging Face and the browser keeps it.
// ClipVoice.say(lines) -> one WAV ArrayBuffer per line (null for a null line).
(() => {
  const LIB = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';   // pinned: a new release can't change it under us
  const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
  const VOICE = 'am_fenrir';                                    // the hardest of its male voices
  let tts = null;
  const load = () => tts || (tts = import(LIB)
    .then(({ KokoroTTS }) => KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm' }))
    .catch((e) => { tts = null; throw e; }));

  // Kokoro reads evenly, so the line is made to sound shouted: no gaps at the ends, a bit faster and higher (tense),
  // then a megaphone (no low end, a hard bite around 2 kHz), driven into distortion and squashed loud
  function trim(x) {
    let a = 0, b = x.length;
    while (a < b && Math.abs(x[a]) < 0.01) a++;
    while (b > a && Math.abs(x[b - 1]) < 0.01) b--;
    return x.slice(Math.max(0, a - 200), Math.min(x.length, b + 800));
  }
  async function shout(x, rate) {
    const y = trim(x), up = 1.09, C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ac = new C(1, Math.ceil(y.length / up) + 2400, rate), b = ac.createBuffer(1, y.length, rate);
    b.getChannelData(0).set(y);
    const src = ac.createBufferSource(); src.buffer = b; src.playbackRate.value = up;
    const f = (type, freq, q, gain) => { const n = ac.createBiquadFilter(); n.type = type; n.frequency.value = freq; n.Q.value = q; if (gain != null) n.gain.value = gain; return n; };
    const pre = ac.createGain(); pre.gain.value = 3.5;
    const drive = ac.createWaveShaper(), curve = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) { const v = i / 1023.5 - 1; curve[i] = Math.tanh(v * 3); }
    drive.curve = curve; drive.oversample = '4x';
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -24; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.08;
    const chain = [src, f('highpass', 260, 0.7), f('peaking', 1900, 1.1, 9), f('peaking', 3200, 1.5, 4), pre, drive, f('lowpass', 5200, 0.7), comp];
    for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i]);
    comp.connect(ac.destination); src.start();
    const out = (await ac.startRendering()).getChannelData(0);
    let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
    if (peak) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak;
    return out;
  }
  // short, shouted bursts: every pause becomes an exclamation
  const bark = (line) => line.replace(/\s*[,;:.]+\s*/g, '! ').replace(/!+/g, '!').trim();
  function wav(y, rate) {                                       // 16-bit mono PCM
    const buf = new ArrayBuffer(44 + y.length * 2), v = new DataView(buf), s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    s(0, 'RIFF'); v.setUint32(4, 36 + y.length * 2, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    s(36, 'data'); v.setUint32(40, y.length * 2, true);
    for (let i = 0; i < y.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, y[i])) * 32767, true);
    return buf;
  }
  async function say(lines) {
    const t = await load(), out = [];
    for (const line of lines) {
      if (!line) { out.push(null); continue; }
      const a = await t.generate(bark(line), { voice: VOICE, speed: 1.2 });
      out.push(wav(await shout(a.audio, a.sampling_rate), a.sampling_rate));
    }
    return out;
  }
  self.ClipVoice = { say, load };
})();
