import { assetRoot, loopback } from './assets.mjs';

const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
const model = 'Xenova/multilingual-e5-small';
const base = loopback ? assetRoot + 'transformers/' : 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/';
let extractor;

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'prepare') {
      const { pipeline, env } = await import(base + 'transformers.min.js');
      env.allowLocalModels = loopback;
      env.allowRemoteModels = !loopback;
      if (loopback) env.localModelPath = assetRoot + 'embedding/';
      env.backends.onnx.wasm.numThreads = 1;
      env.backends.onnx.wasm.wasmPaths = base;
      extractor = await pipeline('feature-extraction', model, {
        revision, device: 'wasm', dtype: 'q8',
        progress_callback: ({ progress, status, file }) => self.postMessage({ progress: true, status, percent: progress, file })
      });
      self.postMessage({ value: true });
    } else {
      const tokens = extractor.tokenizer(data.texts, { truncation: true, max_length: 256, padding: true });
      const output = await extractor.model(tokens);
      const tensor = output.last_hidden_state;
      const [, width, dimension] = tensor.dims;
      const vectors = data.texts.map((_, row) => {
        const vector = new Float32Array(dimension);
        for (let token = 0; token < width; token++) {
          if (!tokens.attention_mask.data[row * width + token]) continue;
          const offset = (row * width + token) * dimension;
          for (let i = 0; i < dimension; i++) vector[i] += tensor.data[offset + i];
        }
        const length = Math.hypot(...vector) || 1;
        return vector.map(value => value / length);
      });
      self.postMessage({ value: vectors }, vectors.map(vector => vector.buffer));
    }
  } catch (error) {
    self.postMessage({ error: String(error?.message || error) });
  }
};
