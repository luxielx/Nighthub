"""NIGHTDECK GPU voice server.
Runs Qwen3-TTS (PyTorch) on the GPU and speaks with the voices in ./voices (cloned from their samples).
Exposes a KoboldCpp-compatible API so NIGHTDECK can use it like any other voice engine:
  GET  /api/extra/version         GET /api/extra/speakers_list
  POST /api/extra/tts  {"input": "...", "voice": "rei.wav", "language": "en"}  -> audio/wav
"""
import argparse, io, json, os, sys, threading, time, traceback, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=5002)
ap.add_argument('--model', required=True)
ap.add_argument('--voices', required=True)
ap.add_argument('--catalog', default='')
ap.add_argument('--line', default='')
ap.add_argument('--dtype', default='bfloat16')
args = ap.parse_args()

def log(*a):
    print(time.strftime('[%H:%M:%S]'), *a, flush=True)

import numpy as np
os.environ.setdefault('MIOPEN_FIND_MODE', 'FAST')
os.environ.setdefault('MIOPEN_LOG_LEVEL', '3')
import torch
if torch.version.hip:   # same as ComfyUI on AMD: native conv kernels are much faster than MIOpen's search here
    torch.backends.cudnn.enabled = False
from qwen_tts import Qwen3TTSModel

dev = 'cuda:0' if torch.cuda.is_available() else 'cpu'
log('torch', torch.__version__, 'device', dev, torch.cuda.get_device_name(0) if dev != 'cpu' else '')
dtype = getattr(torch, args.dtype)
t0 = time.time()
try:
    model = Qwen3TTSModel.from_pretrained(args.model, device_map=dev, dtype=dtype, attn_implementation='sdpa')
except TypeError:
    model = Qwen3TTSModel.from_pretrained(args.model, device_map=dev, dtype=dtype)
log(f'model loaded in {time.time() - t0:.1f}s')

LANG = {'en': 'English', 'ja': 'Japanese', 'zh': 'Chinese', 'ko': 'Korean', 'de': 'German', 'fr': 'French',
        'ru': 'Russian', 'pt': 'Portuguese', 'es': 'Spanish', 'it': 'Italian'}
lines = {}
try:
    for v in json.load(open(args.catalog, encoding='utf-8')):
        lines[v['id']] = v.get('line') or args.line
except Exception:
    pass

prompts, plock = {}, threading.Lock()
def voice_prompt(name):
    vid = os.path.splitext(os.path.basename(name or ''))[0]
    path = os.path.join(args.voices, vid + '.wav')
    if not os.path.exists(path):
        files = sorted(f for f in os.listdir(args.voices) if f.endswith('.wav'))
        if not files:
            raise RuntimeError('no voices in ' + args.voices)
        vid, path = files[0][:-4], os.path.join(args.voices, files[0])
    key = (vid, os.path.getmtime(path))
    with plock:
        if key not in prompts:
            ref_text = lines.get(vid) or args.line
            t = time.time()
            try:
                prompts[key] = model.create_voice_clone_prompt(ref_audio=path, ref_text=ref_text, x_vector_only_mode=False)
            except Exception:
                prompts[key] = model.create_voice_clone_prompt(ref_audio=path, x_vector_only_mode=True)
            log(f'voice {vid} prepared in {time.time() - t:.1f}s')
        return prompts[key]

def to_wav(audio, sr):
    a = np.asarray(audio, dtype=np.float32).reshape(-1)
    pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
    b = io.BytesIO()
    with wave.open(b, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(int(sr)); w.writeframes(pcm)
    return b.getvalue()

gen_lock = threading.Lock()
def synth(text, voice, lang):
    p = voice_prompt(voice)
    with gen_lock, torch.inference_mode():
        t = time.time()
        wavs, sr = model.generate_voice_clone(text=text, language=LANG.get(lang, 'English'), voice_clone_prompt=p, max_new_tokens=2048)
        audio = wavs[0]
        dur = len(np.asarray(audio).reshape(-1)) / sr
        log(f'{dur:.1f}s of speech in {time.time() - t:.1f}s ({voice})')
        return to_wav(audio, sr)

def synth_batch(texts, voice, lang):
    p = voice_prompt(voice)
    with gen_lock, torch.inference_mode():
        t = time.time()
        langs = [LANG.get(lang, 'English')] * len(texts)
        try:
            wavs, sr = model.generate_voice_clone(text=texts, language=langs, voice_clone_prompt=p, max_new_tokens=2048)
        except Exception:
            wavs, sr = model.generate_voice_clone(text=texts, language=langs, voice_clone_prompt=[p] * len(texts), max_new_tokens=2048)
        dur = sum(len(np.asarray(w).reshape(-1)) for w in wavs) / sr
        log(f'batch of {len(texts)}: {dur:.1f}s of speech in {time.time() - t:.1f}s ({voice})')
        return [to_wav(w, sr) for w in wavs]

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ctype='application/json'):
        self.send_response(code); self.send_header('content-type', ctype); self.send_header('content-length', str(len(body)))
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        if self.path.startswith('/api/extra/version'):
            return self.send(200, json.dumps({'result': 'NightdeckTTS', 'version': '1.1', 'batch': True}).encode())
        if self.path.startswith('/api/extra/speakers_list'):
            return self.send(200, json.dumps(sorted(f for f in os.listdir(args.voices) if f.endswith('.wav'))).encode())
        self.send(404, b'{}')
    def do_POST(self):
        if self.path.startswith('/api/extra/tts_batch'):
            try:
                import base64
                b = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
                texts = [str(x).strip() for x in (b.get('inputs') or []) if str(x).strip()][:12]
                if not texts:
                    return self.send(400, b'{"error":"empty inputs"}')
                out = synth_batch(texts, b.get('voice'), b.get('language') or 'en')
                return self.send(200, json.dumps({'wavs': [base64.b64encode(w).decode() for w in out]}).encode())
            except Exception as e:
                traceback.print_exc()
                return self.send(500, json.dumps({'error': str(e)}).encode())
        if not self.path.startswith('/api/extra/tts'):
            return self.send(404, b'{}')
        try:
            b = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
            text = str(b.get('input') or '').strip()
            if not text:
                return self.send(400, b'{"error":"empty input"}')
            self.send(200, synth(text, b.get('voice'), b.get('language') or 'en'), 'audio/wav')
        except Exception as e:
            traceback.print_exc()
            self.send(500, json.dumps({'error': str(e)}).encode())

# warm up the first voice so the first real line is fast
try:
    synth('Hello.', None, 'en')
except Exception:
    traceback.print_exc()
log(f'ready on port {args.port}')
ThreadingHTTPServer(('127.0.0.1', args.port), H).serve_forever()
