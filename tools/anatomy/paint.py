"""
The painting step of backs.py: an open painting model, run on this machine, paints detail over a flat-lit drawing of
a body. It starts from the drawing, so the colours stay the body's own, and a depth guide holds it to the body's shape.

The models, fetched from Hugging Face on the first run into HF_HOME (about 3 GB), and what their licences allow:
  Lykon/dreamshaper-8                    the painting model (Stable Diffusion 1.5 family), CreativeML OpenRAIL-M
  latent-consistency/lcm-lora-sdv1-5     lets it paint in a few steps, so a processor is enough, OpenRAIL++
  lllyasviel/control_v11f1p_sd15_depth   the depth guide, OpenRAIL
All three allow what is painted to be used and published. public/assets/ART-CREDITS.md names them.

Needs: pip install torch diffusers transformers peft
"""
import os, time
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
import numpy as np
from PIL import Image

_pipe = None


def pipe():
    global _pipe
    if _pipe is None:
        import torch
        from diffusers import ControlNetModel, LCMScheduler, StableDiffusionControlNetImg2ImgPipeline
        guide = ControlNetModel.from_pretrained('lllyasviel/control_v11f1p_sd15_depth', variant='fp16', torch_dtype=torch.float32)
        p = StableDiffusionControlNetImg2ImgPipeline.from_pretrained('Lykon/dreamshaper-8', controlnet=guide, variant='fp16', torch_dtype=torch.float32,
                                                                     safety_checker=None, feature_extractor=None, requires_safety_checker=False)
        p.scheduler = LCMScheduler.from_config(p.scheduler.config)
        p.load_lora_weights('latent-consistency/lcm-lora-sdv1-5', weight_name='pytorch_lora_weights.safetensors'); p.fuse_lora()
        p.set_progress_bar_config(disable=True)
        _pipe = p
    return _pipe


def paint(drawing, depth, words, stray=0.6, steps=8, seed=1, avoid=''):
    """drawing: (H,W,3) floats 0..1, sides whole multiples of 8. depth: (H,W) floats, near bright, ground black.
    stray: how far the painting may go from the drawing, 0 (not at all) to 1 (paint anew).
    Returns the painted drawing, the same size, and the seconds it took."""
    import torch
    p = pipe()
    image = Image.fromarray((np.clip(drawing, 0, 1) * 255 + 0.5).astype(np.uint8))
    guide = Image.fromarray((np.clip(np.repeat(depth[..., None], 3, 2), 0, 1) * 255 + 0.5).astype(np.uint8))
    t = time.time()
    out = p(words, negative_prompt=avoid, image=image, control_image=guide, strength=stray, num_inference_steps=steps, guidance_scale=1.5,
            controlnet_conditioning_scale=0.8, generator=torch.Generator().manual_seed(seed)).images[0]
    return np.asarray(out, np.float32) / 255, time.time() - t
