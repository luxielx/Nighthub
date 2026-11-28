# NIGHTDECK: fast video decode for Wan 2.2 TI2V 5B using LightTAE / TAEHV (madebyollin/taehv, MIT).
import torch
import folder_paths
import comfy.model_management as mm
from .taehv import TAEHV

_CACHE = {}


def _wan22_models():
    return [f for f in folder_paths.get_filename_list("vae_approx") if "taew2_2" in f] or ["lighttaew2_2_v2.safetensors"]


class NDFastVideoDecode:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"samples": ("LATENT",), "model_name": (_wan22_models(),)}}

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "decode"
    CATEGORY = "nightdeck"

    def decode(self, samples, model_name):
        dev = mm.get_torch_device()
        if model_name not in _CACHE:
            _CACHE.clear()
            _CACHE[model_name] = TAEHV(folder_paths.get_full_path("vae_approx", model_name)).to(dev, torch.float16).eval()
        tae = _CACHE[model_name]
        lat = samples["samples"].float()                           # [B, 48, T, H, W]: LightTAE takes ComfyUI's latents as-is (tested; normalizing over-saturates)
        x = lat.to(dev, torch.float16).permute(0, 2, 1, 3, 4)      # -> NTCHW
        with torch.no_grad():
            try:
                frames = tae.decode_video(x, parallel=True, show_progress_bar=False)
            except torch.OutOfMemoryError:
                mm.soft_empty_cache()
                frames = tae.decode_video(x, parallel=False, show_progress_bar=False)
        out = frames.flatten(0, 1).permute(0, 2, 3, 1).float().cpu()   # [frames, H, W, 3] in [0, 1]
        return (out,)


NODE_CLASS_MAPPINGS = {"NDFastVideoDecode": NDFastVideoDecode}
NODE_DISPLAY_NAME_MAPPINGS = {"NDFastVideoDecode": "Fast Video Decode (LightTAE · NIGHTDECK)"}
