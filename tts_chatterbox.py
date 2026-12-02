"""NIGHTDECK voice server: Chatterbox Turbo (Resemble AI, MIT) on the GPU.
Speaks with the voices in ./voices: each designed voice sample is the reference clip Chatterbox copies.
Understands stage directions: *laughs*, (sighs), [chuckle] ... become real laughs and sighs.
KoboldCpp-compatible API (same as the other NIGHTDECK voice engines):
  GET  /api/extra/version   GET /api/extra/speakers_list
  POST /api/extra/tts {"input": "...", "voice": "rei.wav"} -> audio/wav
  POST /api/extra/tts_batch {"inputs": [...], "voice": "rei.wav"} -> {"wavs": [base64...]}
"""
import argparse, base64, io, json, os, re, threading, time, traceback, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=5002)
ap.add_argument('--voices', required=True)
ap.add_argument('--weights', default='')
args = ap.parse_args()

def log(*a):
    print(time.strftime('[%H:%M:%S]'), *a, flush=True)

import numpy as np
os.environ.setdefault('MIOPEN_FIND_MODE', 'FAST')
os.environ.setdefault('MIOPEN_LOG_LEVEL', '3')
import torch
if torch.version.hip:   # same as ComfyUI on AMD
    torch.backends.cudnn.enabled = False
from chatterbox.tts_turbo import ChatterboxTurboTTS

# newer numpy/librosa hand back float64 audio; Chatterbox's tokenizer wants float32
import librosa as _lr
_lr_load, _lr_res = _lr.load, _lr.resample
def _load(*a, **k):
    y, sr = _lr_load(*a, **k)
    return np.asarray(y, dtype=np.float32), sr
_lr.load = _load
_lr.resample = lambda *a, **k: np.asarray(_lr_res(*a, **k), dtype=np.float32)
try:
    from chatterbox.models.s3tokenizer import s3tokenizer as _s3
    _lms = _s3.S3Tokenizer.log_mel_spectrogram
    def _lms32(self, audio, *a, **k):
        if torch.is_tensor(audio):
            audio = audio.float()
        elif isinstance(audio, np.ndarray):
            audio = audio.astype(np.float32)
        if hasattr(self, '_mel_filters') and torch.is_tensor(self._mel_filters) and self._mel_filters.dtype != torch.float32:
            self._mel_filters = self._mel_filters.float()
        return _lms(self, audio, *a, **k)
    _s3.S3Tokenizer.log_mel_spectrogram = _lms32
except Exception as e:
    print('s3tokenizer patch skipped:', e, flush=True)

dev = 'cuda' if torch.cuda.is_available() else 'cpu'
log('torch', torch.__version__, 'device', dev, torch.cuda.get_device_name(0) if dev != 'cpu' else '')
t0 = time.time()
if args.weights and os.path.isdir(args.weights):   # weights already on E: in a plain folder: never touch the Hugging Face cache
    import chatterbox.tts_turbo as _tt
    _tt.snapshot_download = lambda *a, **k: args.weights
model = ChatterboxTurboTTS.from_pretrained(device=dev)
log(f'Chatterbox Turbo loaded in {time.time() - t0:.1f}s')

# stage directions -> Chatterbox's sound tags
TAGS = [(r'laugh(s|ing|ed)?|giggl(e|es|ing)', '[laugh]'), (r'chuckl(e|es|ing)', '[chuckle]'), (r'sigh(s|ing|ed)?', '[sigh]'), (r'gasp(s|ing|ed)?', '[gasp]'),
        (r'cough(s|ing)?', '[cough]'), (r'groan(s|ing)?|moan(s|ing)?', '[groan]'), (r'sniff(s|les|ling)?', '[sniff]'), (r'clears? (her |his )?throat', '[clear throat]'), (r'shh+|shush(es)?', '[shush]')]
def prep(text):
    def tag(m):
        inner = m.group(1).strip().lower()
        for pat, t in TAGS:
            if re.search(r'\b(' + pat + r')\b', inner):
                return ' ' + t + ' '
        return ' '   # other actions are not spoken
    t = re.sub(r'\*([^*]{1,80})\*', tag, text)
    t = re.sub(r'\(([^)]{1,60})\)', tag, t)
    return re.sub(r'\s+', ' ', t).strip()

def ref(name):
    vid = os.path.splitext(os.path.basename(name or ''))[0]
    path = os.path.join(args.voices, vid + '.wav')
    if not os.path.exists(path):
        files = sorted(f for f in os.listdir(args.voices) if f.endswith('.wav'))
        if not files:
            raise RuntimeError('no voices in ' + args.voices)
        path = os.path.join(args.voices, files[0])
    return path

def to_wav(audio, sr):
    a = audio.detach().float().cpu().numpy().reshape(-1) if hasattr(audio, 'detach') else np.asarray(audio, dtype=np.float32).reshape(-1)
    pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
    b = io.BytesIO()
    with wave.open(b, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(int(sr)); w.writeframes(pcm)
    return b.getvalue()

lock = threading.Lock()
def synth(text, voice, exaggeration=None):
    t = prep(text)
    if not t:
        t = '...'
    with lock, torch.inference_mode():
        s = time.time()
        kw = {}
        if exaggeration is not None:   # how emotional she sounds (from her mood)
            kw['exaggeration'] = max(0.25, min(1.0, float(exaggeration)))
        try:
            wav = model.generate(t, audio_prompt_path=ref(voice), **kw)
        except TypeError:
            wav = model.generate(t, audio_prompt_path=ref(voice))
        sec = wav.shape[-1] / model.sr
        log(f'{sec:.1f}s of speech in {time.time() - s:.1f}s ({voice})')
        return to_wav(wav, model.sr)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ctype='application/json'):
        self.send_response(code); self.send_header('content-type', ctype); self.send_header('content-length', str(len(body)))
        self.end_headers(); self.wfile.write(body)
    def body(self):
        return json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
    def do_GET(self):
        if self.path.startswith('/api/extra/version'):
            return self.send(200, json.dumps({'result': 'NightdeckTTS', 'version': '1.1', 'engine': 'chatterbox-turbo', 'batch': True}).encode())
        if self.path.startswith('/api/extra/speakers_list'):
            return self.send(200, json.dumps(sorted(f for f in os.listdir(args.voices) if f.endswith('.wav'))).encode())
        self.send(404, b'{}')
    def do_POST(self):
        try:
            if self.path.startswith('/api/extra/tts_batch'):
                b = self.body()
                texts = [str(x).strip() for x in (b.get('inputs') or []) if str(x).strip()][:12]
                if not texts:
                    return self.send(400, b'{"error":"empty inputs"}')
                return self.send(200, json.dumps({'wavs': [base64.b64encode(synth(x, b.get('voice'), b.get('exaggeration'))).decode() for x in texts]}).encode())
            if self.path.startswith('/api/extra/tts'):
                b = self.body()
                text = str(b.get('input') or '').strip()
                if not text:
                    return self.send(400, b'{"error":"empty input"}')
                return self.send(200, synth(text, b.get('voice'), b.get('exaggeration')), 'audio/wav')
            self.send(404, b'{}')
        except Exception as e:
            traceback.print_exc()
            self.send(500, json.dumps({'error': str(e)}).encode())

try:
    synth('Hello.', None)   # warm up
except Exception:
    traceback.print_exc()
log(f'ready on port {args.port}')
ThreadingHTTPServer(('127.0.0.1', args.port), H).serve_forever()
