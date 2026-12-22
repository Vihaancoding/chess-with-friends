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

  // louder and harder: no gaps at the ends, then pushed into a soft clip, like someone barking into a mic
  function bark(x) {
    let a = 0, b = x.length;
    while (a < b && Math.abs(x[a]) < 0.01) a++;
    while (b > a && Math.abs(x[b - 1]) < 0.01) b--;
    const y = x.slice(Math.max(0, a - 200), Math.min(x.length, b + 800));
    let peak = 0; for (const v of y) peak = Math.max(peak, Math.abs(v));
    const g = peak ? 2.2 / peak : 1, k = Math.tanh(2.2);
    for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * g) / k * 0.95;
    return y;
  }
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
      const a = await t.generate(line, { voice: VOICE, speed: 1.12 });
      out.push(wav(bark(a.audio), a.sampling_rate));
    }
    return out;
  }
  self.ClipVoice = { say, load };
})();
