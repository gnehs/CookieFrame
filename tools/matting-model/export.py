"""Export the pinned BiRefNet-matting weights to ONNX.

Usage: uv run export.py <out.onnx> [--weights DIR]

Graph: input `image` [1, 3, 1024, 1024] RGB in 0..1, output `matte` [1, 1, 1024, 1024] in 0..1.
"""

import argparse
import hashlib
import os
import tempfile
import urllib.request
from pathlib import Path

REPO = "ZhengPeng7/BiRefNet-matting"
REVISION = "8f8a4ff740900da6d8115ebff754bb4daae2e4cd"

# birefnet.py is executed, so it is pinned like the weights.
FILES = {
    "config.json": "b2b235983b80fbff325976ca517bb7eda25e915b84a97b150eca41266cf8a13b",
    "BiRefNet_config.py": "e7b8c2a74f6cea6a59553d517f71d47f2c1d90e670a13416af17c25fe2f3dc52",
    "birefnet.py": "2a45b4e0ece72d7c4212bca1a988e7d7e52bfe9f98ec59c58b8809c8a8b7a831",
    "model.safetensors": "a9875de5b1e6c8eb5fdaa8c727a82927ce442cdc87ba3abee6a77e6fa46c25bb",
}

# DeformConv is a native operator from this opset on.
OPSET = 19


def fetch(weights: Path) -> None:
    weights.mkdir(parents=True, exist_ok=True)
    for name, expected in FILES.items():
        path = weights / name
        if not path.exists():
            print(f"downloading {name}", flush=True)
            part = path.with_name(f"{name}.part")
            urllib.request.urlretrieve(f"https://huggingface.co/{REPO}/resolve/{REVISION}/{name}", part)
            os.replace(part, path)
        with path.open("rb") as f:
            actual = hashlib.file_digest(f, "sha256").hexdigest()
        if actual != expected:
            raise SystemExit(f"{path}: SHA-256 is {actual}, expected {expected}")


def export(weights: Path, out: Path) -> None:
    import torch
    from torch.onnx import register_custom_op_symbolic
    from torch.onnx.symbolic_helper import parse_args
    from transformers import AutoModelForImageSegmentation

    @parse_args("v", "v", "v", "v", "v", "i", "i", "i", "i", "i", "i", "i", "i", "b")
    def deform_conv2d(g, x, weight, offset, mask, bias, sh, sw, ph, pw, dh, dw, groups, offset_groups, use_mask):
        args = [x, weight, offset, bias] + ([mask] if use_mask else [])
        return g.op("DeformConv", *args, strides_i=[sh, sw], pads_i=[ph, pw, ph, pw],
                    dilations_i=[dh, dw], group_i=groups, offset_group_i=offset_groups)

    register_custom_op_symbolic("torchvision::deform_conv2d", deform_conv2d, OPSET)

    class Matting(torch.nn.Module):
        def __init__(self, net):
            super().__init__()
            self.net = net
            self.register_buffer("mean", torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1))
            self.register_buffer("std", torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1))

        def forward(self, image):
            return self.net((image - self.mean) / self.std)[-1].sigmoid()

    net = AutoModelForImageSegmentation.from_pretrained(str(weights), trust_remote_code=True, low_cpu_mem_usage=False)
    with torch.no_grad():
        torch.onnx.export(Matting(net.eval()).eval(), (torch.zeros(1, 3, 1024, 1024),), str(out),
                          input_names=["image"], output_names=["matte"], opset_version=OPSET, dynamo=False)


def halve_weights(source: Path, out: Path) -> None:
    """Store weights as float16 and cast them back on load: half the file, still computed in float32."""
    import math

    import numpy as np
    import onnx
    from onnx import TensorProto, helper, numpy_helper

    model = onnx.load(source)
    graph = model.graph
    weights, casts = [], []
    for w in graph.initializer:
        if w.data_type == TensorProto.FLOAT and math.prod(w.dims) >= 1024:
            half = numpy_helper.from_array(numpy_helper.to_array(w).astype(np.float16), f"{w.name}_fp16")
            casts.append(helper.make_node("Cast", [half.name], [w.name], to=TensorProto.FLOAT))
            weights.append(half)
        else:
            weights.append(w)
    nodes = [*casts, *graph.node]
    del graph.initializer[:], graph.node[:]
    graph.initializer.extend(weights)
    graph.node.extend(nodes)
    onnx.save(model, out)


def main() -> None:
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("out", type=Path)
    args.add_argument("--weights", type=Path, help="reuse or keep the downloaded PyTorch weights here")
    a = args.parse_args()
    a.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        weights = a.weights or Path(tmp) / "weights"
        fetch(weights)
        full = Path(tmp) / "full.onnx"
        export(weights, full)
        halve_weights(full, a.out)
    print(f"{a.out}: {a.out.stat().st_size / 2**20:.0f} MB")


if __name__ == "__main__":
    main()
