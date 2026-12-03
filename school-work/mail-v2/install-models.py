"""Prepare fixed model assets before opening the local application."""

import argparse
import concurrent.futures
import hashlib
import json
import shutil
import subprocess
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent / 'assets'
TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/'
EMBEDDING = 'https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/'
WEBLLM = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/'
QWEN = 'https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f32_1-MLC/resolve/8e6ec5f417c7d0e1414703ef619b8a24686e3ab0/'
WASM = 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/5b7251f3bdce957be2a7bf73a6f6c560d9874df4/web-llm-models/v0_2_87/base/Qwen2-0.5B-Instruct-q4f32_1_cs1k-webgpu.wasm'

def download_file(relative, url):
    target = ROOT / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + '.partial')
    try:
        if shutil.which('curl'):
            subprocess.run(['curl', '--fail', '--silent', '--show-error', '--location', '--retry', '2',
                            '--max-time', '300', '--output', str(partial), url], check=True)
        else:
            with urllib.request.urlopen(url, timeout=60) as response, partial.open('wb') as output:
                shutil.copyfileobj(response, output)
        if not partial.stat().st_size:
            raise ValueError('빈 다운로드 파일: ' + relative)
        partial.replace(target)
        with target.open('rb') as file:
            digest = hashlib.file_digest(file, 'sha256').hexdigest()
        print(relative, target.stat().st_size, flush=True)
        return relative, {'source': url, 'sha256': digest, 'bytes': target.stat().st_size}
    finally:
        partial.unlink(missing_ok=True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--precise', action='store_true', help='WebLLM 모델도 설치')
    args = parser.parse_args()
    files = {
        'transformers/' + name: TRANSFORMERS + 'dist/' + name for name in (
            'transformers.min.js', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm')
    }
    files.update({'embedding/Xenova/multilingual-e5-small/' + name: EMBEDDING + name for name in (
        'config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx')})
    if args.precise:
        files.update({'webllm/index.js': WEBLLM + 'lib/index.js', 'webllm/model.wasm': WASM})
        files.update({'webllm/resolve/local/' + name: QWEN + name for name in (
            'mlc-chat-config.json', 'tokenizer.json', 'tensor-cache.json', *(f'params_shard_{i}.bin' for i in range(8)))})
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(download_file, name, url) for name, url in files.items()]
        manifest = dict(future.result() for future in futures)
    (ROOT / 'installed.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')

if __name__ == '__main__':
    main()
