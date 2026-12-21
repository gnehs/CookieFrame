# CUDA 12.8 以上才支援 RTX 50 系列（Blackwell）
FROM pytorch/pytorch:2.11.0-cuda12.8-cudnn9-runtime

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    MODELS_DIR=/models \
    HF_HOME=/tmp/hf \
    IDLE_UNLOAD_SECONDS=300

WORKDIR /app
RUN pip install uv

# torch、torchvision 由基底映像提供，pyproject 的 torch 群組不會安裝
COPY pyproject.toml README.md ./
COPY src ./src
RUN uv pip install --system --python "$(which python)" --no-cache . \
    && python -c "import torch, torchvision, matting; print(torch.__version__, torch.version.cuda)"

RUN useradd --uid 1000 --create-home app && mkdir /models && chown app /models
USER app
VOLUME /models
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/healthz', timeout=3)"

CMD ["uvicorn", "matting.app:app_factory", "--factory", "--host", "0.0.0.0", "--port", "8000"]
