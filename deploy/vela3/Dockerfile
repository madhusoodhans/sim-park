# vela3-flash guard service image: the ROCm PyTorch base (torch 2.14 + ROCm 10.1, same base as the vela3 notebooks)
# plus the notebooks' pinned packages (transformers 5.17.0, the version vela3-flash / d3-flash were verified on) and FastAPI.
FROM rocm/pytorch:rocm10.1.0_ubuntu24.04_py3.12_pytorch_release_2.14.0
RUN pip install --no-cache-dir "transformers==5.17.0" "accelerate==1.15.0" "safetensors==0.8.0" "tokenizers==0.23.3" \
      "huggingface_hub==1.33.0" "opencv-python-headless==5.0.0.93" pillow fastapi "uvicorn[standard]"
ENTRYPOINT []
