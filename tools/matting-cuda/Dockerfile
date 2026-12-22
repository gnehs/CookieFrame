# syntax=docker/dockerfile:1
# Published as cookieframe-assets:cuda (amd64): the CUDA provider of ONNX Runtime and the NVIDIA
# libraries it loads. ORT_VERSION must match onnxruntime-node in apps/server; the app build checks it.
FROM python:3.13-slim AS libs
ARG ORT_VERSION=1.31.1
ADD --checksum=sha256:cfb5315b87f812d8d91194075eb4aab3cbfd97a932f2b56c9bfa41e36087c4a2 \
    https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime.gpu.linux/${ORT_VERSION}/microsoft.ml.onnxruntime.gpu.linux.${ORT_VERSION}.nupkg /tmp/ort.nupkg
COPY requirements.txt /tmp/
RUN pip install --no-cache-dir --no-deps --require-hashes --target /tmp/nvidia -r /tmp/requirements.txt \
 && python -m zipfile -e /tmp/ort.nupkg /tmp/ort \
 && mkdir -p /opt/cuda/provider \
 && find /tmp/nvidia -name '*.so*' ! -name '*.alt.*' ! -name 'libnvblas*' -exec mv -t /opt/cuda {} + \
 && mv /tmp/ort/runtimes/linux-x64/native/libonnxruntime_providers_cuda.so /tmp/ort/runtimes/linux-x64/native/libonnxruntime_providers_shared.so /opt/cuda/provider/ \
 && chmod 644 /opt/cuda/*.so* /opt/cuda/provider/* \
 && echo "$ORT_VERSION" > /opt/cuda/ort-version

FROM scratch
COPY --from=libs /opt/cuda /
