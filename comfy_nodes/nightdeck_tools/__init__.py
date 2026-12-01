"""NIGHTDECK tools for ComfyUI.

NDFaceCrop  -> finds the main anime face (deepghs anime_face_detection, ONNX) and returns a square crop scaled up,
               plus the box, so the face can be redrawn at full resolution (a light "face detailer").
NDFacePaste -> pastes the redrawn face back with a soft feathered edge.
NDRemoveBG  -> cuts the character out (isnet-anime, ONNX) and returns an RGBA image + mask.

Only needs onnxruntime (CPU); does not touch torch/ROCm.
"""
import os
import numpy as np
import torch
from PIL import Image
import folder_paths

_SESS = {}
def _model_path(name):
    """models/nightdeck/<name> in the install, or next to any checkpoints folder (shared model folders)."""
    dirs = [os.path.join(folder_paths.models_dir, "nightdeck")]
    try:
        dirs += [os.path.join(os.path.dirname(p.rstrip("/\\")), "nightdeck") for p in folder_paths.get_folder_paths("checkpoints")]
    except Exception:
        pass
    for d in dirs:
        if os.path.exists(os.path.join(d, name)):
            return os.path.join(d, name)
    raise RuntimeError(f"NIGHTDECK: model {name} not found in {dirs} (install the add-on in NIGHTDECK settings)")


def _session(name):
    import onnxruntime as ort
    if name not in _SESS:
        path = _model_path(name)
        _SESS[name] = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
    return _SESS[name]


def _to_np(img_t):  # [H,W,C] 0..1 tensor -> uint8 HxWx3
    a = img_t.detach().cpu().numpy()
    return (np.clip(a[..., :3], 0, 1) * 255).astype(np.uint8)


def _iou(a, b):
    x0, y0, x1, y1 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0


def detect_faces(rgb, thr=0.35):
    s = _session("anime_face_v1.4_s.onnx")
    inp = s.get_inputs()[0]
    size = inp.shape[2] if isinstance(inp.shape[2], int) else 640
    H, W = rgb.shape[:2]
    r = size / max(H, W)
    nh, nw = max(1, int(round(H * r))), max(1, int(round(W * r)))
    canvas = np.full((size, size, 3), 114, np.uint8)
    canvas[:nh, :nw] = np.asarray(Image.fromarray(rgb).resize((nw, nh), Image.BILINEAR))
    x = canvas.astype(np.float32).transpose(2, 0, 1)[None] / 255.0
    out = s.run(None, {inp.name: x})[0][0]
    if out.shape[0] > out.shape[1]:
        out = out.T  # -> (4+nc, N)
    boxes, scores = out[:4].T, out[4:].max(0)
    found = []
    for (cx, cy, w, h), sc in zip(boxes[scores > thr], scores[scores > thr]):
        found.append([(cx - w / 2) / r, (cy - h / 2) / r, (cx + w / 2) / r, (cy + h / 2) / r, float(sc)])
    found.sort(key=lambda b: -b[4])
    kept = []
    for b in found:
        if all(_iou(b, k) < 0.45 for k in kept):
            kept.append(b)
    return kept


class NDFaceCrop:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"image": ("IMAGE",), "padding": ("FLOAT", {"default": 1.9, "min": 1.0, "max": 4.0, "step": 0.1}),
                             "size": ("INT", {"default": 1024, "min": 256, "max": 2048, "step": 64})}}
    RETURN_TYPES = ("IMAGE", "ND_BOX")
    RETURN_NAMES = ("face", "box")
    FUNCTION = "run"
    CATEGORY = "nightdeck"

    def run(self, image, padding, size):
        rgb = _to_np(image[0])
        H, W = rgb.shape[:2]
        box = None
        try:
            faces = detect_faces(rgb)
        except Exception as e:
            print("NDFaceCrop:", e)
            faces = []
        if faces:
            # biggest face (the main character), not just the most confident
            x0, y0, x1, y1, _ = max(faces, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
            side = max(x1 - x0, y1 - y0) * padding
            side = min(side, W, H)
            if side >= 48 and side < min(W, H) * 0.9:   # big faces are already detailed enough
                cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
                bx0 = int(round(min(max(0, cx - side / 2), W - side)))
                by0 = int(round(min(max(0, cy - side / 2), H - side)))
                box = (bx0, by0, int(side), int(side))
        if box is None:
            crop = Image.fromarray(rgb).resize((size, size), Image.LANCZOS)
        else:
            x, y, s, _ = box
            crop = Image.fromarray(rgb[y:y + s, x:x + s]).resize((size, size), Image.LANCZOS)
        t = torch.from_numpy(np.asarray(crop).astype(np.float32) / 255.0)[None]
        return (t, {"box": box, "W": W, "H": H})


class NDFacePaste:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"image": ("IMAGE",), "face": ("IMAGE",), "box": ("ND_BOX",),
                             "feather": ("FLOAT", {"default": 0.14, "min": 0.0, "max": 0.45, "step": 0.01})}}
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "run"
    CATEGORY = "nightdeck"

    def run(self, image, face, box, feather):
        if not box or not box.get("box"):
            return (image,)
        x, y, s, _ = box["box"]
        base = image[0].detach().cpu().numpy()[..., :3].copy()
        f = Image.fromarray(_to_np(face[0])).resize((s, s), Image.LANCZOS)
        f = np.asarray(f).astype(np.float32) / 255.0
        ramp = max(1, int(s * feather))
        m1 = np.ones(s, np.float32)
        m1[:ramp] = np.linspace(0, 1, ramp)
        m1[-ramp:] = np.linspace(1, 0, ramp)
        mask = np.outer(m1, m1)[..., None]
        region = base[y:y + s, x:x + s]
        base[y:y + s, x:x + s] = region * (1 - mask) + f[:region.shape[0], :region.shape[1]] * mask
        return (torch.from_numpy(base)[None],)


class NDRemoveBG:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"image": ("IMAGE",)},
                "optional": {"keep_largest": ("BOOLEAN", {"default": False})}}
    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("rgba", "mask")
    FUNCTION = "run"
    CATEGORY = "nightdeck"

    @staticmethod
    def _largest(alpha, rgb):
        """Keep only the biggest figure (drops extra mini chibis / sheet copies), then trim to a padded square."""
        from collections import deque
        H, W = alpha.shape
        G = 160
        full = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8), "L").resize((G, G), Image.BILINEAR)) > 70
        g = full.copy()
        for _ in range(3):   # erode first so figures that only touch at the edges come apart
            e = g.copy()
            e[1:] &= g[:-1]; e[:-1] &= g[1:]; e[:, 1:] &= g[:, :-1]; e[:, :-1] &= g[:, 1:]
            g = e
        lab = np.zeros((G, G), np.int32); sizes = [0]; n = 0
        for y in range(G):
            for x in range(G):
                if g[y, x] and not lab[y, x]:
                    n += 1; sz = 0; q = deque([(y, x)]); lab[y, x] = n
                    while q:
                        cy, cx = q.popleft(); sz += 1
                        for ny, nx in ((cy+1, cx), (cy-1, cx), (cy, cx+1), (cy, cx-1)):
                            if 0 <= ny < G and 0 <= nx < G and g[ny, nx] and not lab[ny, nx]:
                                lab[ny, nx] = n; q.append((ny, nx))
                    sizes.append(sz)
        if n == 0:
            return alpha, rgb
        best = int(np.argmax(sizes))
        keep = lab == best
        for _ in range(5):   # grow back (only into the original shape) so soft edges and hair strands survive
            k = keep.copy()
            k[1:] |= keep[:-1]; k[:-1] |= keep[1:]; k[:, 1:] |= keep[:, :-1]; k[:, :-1] |= keep[:, 1:]
            keep = k & full
        km = np.asarray(Image.fromarray(keep.astype(np.uint8) * 255, "L").resize((W, H), Image.BILINEAR)).astype(np.float32) / 255.0
        alpha = alpha * km
        ys, xs = np.where(alpha > 0.1)
        if len(ys) == 0:
            return alpha, rgb
        y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
        side = int(max(y1 - y0, x1 - x0) * 1.08) + 2
        cy, cx = (y0 + y1) // 2, (x0 + x1) // 2
        out_a = np.zeros((side, side), np.float32); out_c = np.full((side, side, 3), 255, np.uint8)
        sy, sx = cy - side // 2, cx - side // 2
        ay0, ax0 = max(sy, 0), max(sx, 0); ay1, ax1 = min(sy + side, H), min(sx + side, W)
        out_a[ay0 - sy:ay1 - sy, ax0 - sx:ax1 - sx] = alpha[ay0:ay1, ax0:ax1]
        out_c[ay0 - sy:ay1 - sy, ax0 - sx:ax1 - sx] = rgb[ay0:ay1, ax0:ax1]
        return out_a, out_c

    def run(self, image, keep_largest=False):
        s = _session("isnet-anime.onnx")
        inp = s.get_inputs()[0]
        outs, masks = [], []
        for img in image:
            rgb = _to_np(img)
            H, W = rgb.shape[:2]
            im = np.asarray(Image.fromarray(rgb).resize((1024, 1024), Image.LANCZOS)).astype(np.float32)
            im = im / max(im.max(), 1e-6)
            mean = np.array([0.485, 0.456, 0.406], np.float32)
            x = ((im - mean) / 1.0).transpose(2, 0, 1)[None].astype(np.float32)
            pred = s.run(None, {inp.name: x})[0][0, 0]
            pred = (pred - pred.min()) / max(pred.max() - pred.min(), 1e-6)
            alpha = np.asarray(Image.fromarray((pred * 255).astype(np.uint8), "L").resize((W, H), Image.LANCZOS)).astype(np.float32) / 255.0
            if keep_largest:
                alpha, rgb = self._largest(alpha, rgb)
            rgba = np.concatenate([rgb.astype(np.float32) / 255.0, alpha[..., None]], axis=2)
            outs.append(torch.from_numpy(rgba))
            masks.append(torch.from_numpy(1.0 - alpha))   # ComfyUI convention: 1 = transparent
        return (torch.stack(outs), torch.stack(masks))


NODE_CLASS_MAPPINGS = {"NDFaceCrop": NDFaceCrop, "NDFacePaste": NDFacePaste, "NDRemoveBG": NDRemoveBG}
NODE_DISPLAY_NAME_MAPPINGS = {"NDFaceCrop": "ND Face Crop (detailer)", "NDFacePaste": "ND Face Paste (detailer)", "NDRemoveBG": "ND Remove Background (anime)"}
