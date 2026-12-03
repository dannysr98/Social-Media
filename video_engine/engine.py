"""
Free AI video engine for Social Studio: animates a still image into a short live-action clip
with the open LTX-Video model. Meant to run on Google Colab's free T4 GPU (see colab.ipynb).

HTTP API (local only; the Social Studio server calls it):
  GET  /health            -> {"ready": bool, "error": str|null}
  POST /jobs              JSON {prompt, image (base64), width, height, num_frames, seed}  -> {"id"}
  GET  /jobs/<id>         -> {"status": queued|running|done|error, "step", "steps", "error"}
  GET  /jobs/<id>/video   -> video/mp4

Run:  python video_engine/engine.py --port 7860
Set MOCK=1 to fake the model (for testing without a GPU; needs ffmpeg).
"""

import argparse
import base64
import io
import json
import os
import queue
import subprocess
import tempfile
import threading
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL = os.environ.get("LTX_MODEL", "Lightricks/LTX-Video")
STEPS = int(os.environ.get("LTX_STEPS", "30"))
NEGATIVE = "worst quality, inconsistent motion, blurry, jittery, distorted, watermark, text, logo"
MOCK = os.environ.get("MOCK") == "1"

state = {"ready": False, "error": None}
pipe = None
jobs: dict[str, dict] = {}
work: "queue.Queue[str]" = queue.Queue()
outdir = tempfile.mkdtemp(prefix="ltx-")


def load_model():
    global pipe
    if MOCK:
        state["ready"] = True
        return
    try:
        import torch
        from diffusers import LTXImageToVideoPipeline

        if not torch.cuda.is_available():
            raise RuntimeError("No GPU found. In Colab: Runtime → Change runtime type → T4 GPU, then run again.")
        # T4-class GPUs (compute capability < 8) are fast in float16; newer GPUs prefer bfloat16.
        major, _ = torch.cuda.get_device_capability()
        dtype = torch.bfloat16 if major >= 8 else torch.float16
        print(f"Loading {MODEL} in {dtype} … (first run downloads the model, a few minutes)", flush=True)
        try:
            # Free Colab has ~13 GB of RAM and a 16 GB GPU. Loading the large T5 text encoder in 8-bit
            # (~5 GB instead of ~9.5 GB) lets the whole model sit on the GPU without running out of RAM.
            from transformers import BitsAndBytesConfig, T5EncoderModel

            text_encoder = T5EncoderModel.from_pretrained(
                MODEL,
                subfolder="text_encoder",
                quantization_config=BitsAndBytesConfig(load_in_8bit=True),
                torch_dtype=dtype,
                device_map={"": 0},
            )
            p = LTXImageToVideoPipeline.from_pretrained(MODEL, text_encoder=text_encoder, torch_dtype=dtype)
            p.to("cuda")
        except ImportError:
            # Without bitsandbytes, keep parts in RAM and move each to the GPU only while it's used.
            p = LTXImageToVideoPipeline.from_pretrained(MODEL, torch_dtype=dtype)
            p.enable_model_cpu_offload()
        p.vae.enable_tiling()
        pipe = p
        state["ready"] = True
        print("Video engine ready.", flush=True)
    except Exception as e:  # surfaced through /health
        state["error"] = f"{type(e).__name__}: {e}"
        traceback.print_exc()


def run_job(job_id: str):
    job = jobs[job_id]
    req = job["request"]
    job["status"] = "running"
    out = os.path.join(outdir, f"{job_id}.mp4")
    from PIL import Image

    image = Image.open(io.BytesIO(base64.b64decode(req["image"]))).convert("RGB")
    w, h, frames = req["width"], req["height"], req["num_frames"]
    image = cover_resize(image, w, h)

    if MOCK:
        src = os.path.join(outdir, f"{job_id}.png")
        image.save(src)
        secs = frames / 24
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-loop", "1", "-i", src, "-t", f"{secs:.2f}", "-vf",
             f"zoompan=z='1+0.002*on':d=1:s={w}x{h}:fps=24,format=yuv420p", "-c:v", "libx264", out],
            check=True,
        )
        job["step"] = job["steps"]
    else:
        import torch
        from diffusers.utils import export_to_video

        def on_step(_pipe, step, _t, kwargs):
            job["step"] = step + 1
            return kwargs

        generator = torch.Generator("cpu").manual_seed(int(req.get("seed", 0)))
        result = pipe(
            image=image,
            prompt=req["prompt"],
            negative_prompt=NEGATIVE,
            width=w,
            height=h,
            num_frames=frames,
            num_inference_steps=job["steps"],
            generator=generator,
            callback_on_step_end=on_step,
        )
        export_to_video(result.frames[0], out, fps=24)
        torch.cuda.empty_cache()

    job["path"] = out
    job["status"] = "done"


def cover_resize(img, w, h):
    """Scale and center-crop so the image exactly fills w x h."""
    scale = max(w / img.width, h / img.height)
    img = img.resize((max(w, round(img.width * scale)), max(h, round(img.height * scale))))
    left, top = (img.width - w) // 2, (img.height - h) // 2
    return img.crop((left, top, left + w, top + h))


def worker():
    while True:
        job_id = work.get()
        try:
            run_job(job_id)
        except Exception as e:
            jobs[job_id].update(status="error", error=f"{type(e).__name__}: {e}")
            traceback.print_exc()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_json(self, data, code=200):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parts = self.path.strip("/").split("/")
        if parts == ["health"]:
            return self.send_json(state)
        if len(parts) >= 2 and parts[0] == "jobs" and parts[1] in jobs:
            job = jobs[parts[1]]
            if len(parts) == 3 and parts[2] == "video" and job["status"] == "done":
                data = open(job["path"], "rb").read()
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            ahead = sum(1 for j in jobs.values() if j["status"] == "queued" and j["created"] < job["created"])
            return self.send_json({k: job.get(k) for k in ("status", "step", "steps", "error")} | {"ahead": ahead})
        self.send_json({"error": "not found"}, 404)

    def do_POST(self):
        if self.path.strip("/") != "jobs":
            return self.send_json({"error": "not found"}, 404)
        if not state["ready"]:
            return self.send_json({"error": state["error"] or "The video engine is still loading."}, 503)
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            w, h = int(req["width"]), int(req["height"])
            frames = int(req["num_frames"])
            if w % 32 or h % 32 or (frames - 1) % 8 or not req.get("prompt") or not req.get("image"):
                raise ValueError("width/height must be multiples of 32, num_frames 8k+1, prompt and image required")
        except Exception as e:
            return self.send_json({"error": str(e)}, 400)
        job_id = uuid.uuid4().hex
        jobs[job_id] = {"request": req, "status": "queued", "step": 0, "steps": STEPS, "error": None,
                        "created": len(jobs)}
        work.put(job_id)
        self.send_json({"id": job_id})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=7860)
    args = ap.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"Video engine listening on port {args.port}", flush=True)
    load_model()
    threading.Thread(target=worker, daemon=True).start()
    threading.Event().wait()
