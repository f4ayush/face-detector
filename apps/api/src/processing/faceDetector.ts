import { createRequire } from 'node:module';
import path from 'node:path';
import type * as FaceApi from '@vladmandic/face-api';
import type * as TfJs from '@tensorflow/tfjs';
import type * as TfWasm from '@tensorflow/tfjs-backend-wasm';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import type { RawImage } from './decode.js';

const require = createRequire(import.meta.url);

export interface DetectedFace {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
}

type FaceApiModule = typeof FaceApi;

let faceapi: FaceApiModule | null = null;
let loading: Promise<FaceApiModule> | null = null;

/**
 * Lazily initialise TensorFlow.js + face-api once per process. The WASM backend needs no
 * native build and runs on any CPU; if it can't initialise we fall back to the pure-JS CPU
 * backend (slower, same results). Model weights ship inside the npm package, so nothing is
 * downloaded at runtime.
 */
export async function getFaceApi(): Promise<FaceApiModule> {
  if (faceapi) return faceapi;
  if (loading) return loading;
  loading = (async () => {
    // The node-wasm bundle is CommonJS; require() keeps its named exports intact under ESM.
    const api = require('@vladmandic/face-api/dist/face-api.node-wasm.js') as FaceApiModule;
    const tf = api.tf as unknown as typeof TfJs;

    let backend = 'wasm';
    try {
      const wasm = require('@tensorflow/tfjs-backend-wasm') as typeof TfWasm;
      const wasmDir = path.dirname(
        require.resolve('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm'),
      );
      wasm.setWasmPaths(wasmDir + path.sep);
      const ok = await tf.setBackend('wasm');
      if (!ok) throw new Error('setBackend(wasm) returned false');
    } catch (err) {
      logger.warn({ err }, 'WASM backend unavailable, falling back to CPU backend');
      await tf.setBackend('cpu');
      backend = 'cpu';
    }
    await tf.ready();

    const modelDir = path.dirname(
      require.resolve('@vladmandic/face-api/model/ssd_mobilenetv1_model-weights_manifest.json'),
    );
    if (env.FACE_MODEL === 'tiny_face_detector') {
      await api.nets.tinyFaceDetector.loadFromDisk(modelDir);
    } else {
      await api.nets.ssdMobilenetv1.loadFromDisk(modelDir);
    }
    logger.info({ backend, model: env.FACE_MODEL, tf: tf.version_core }, 'face detector ready');
    faceapi = api;
    return api;
  })();
  return loading;
}

/** Detect faces in RGB pixel data. Coordinates are in the input image's pixel space. */
export async function detectFaces(img: RawImage, minConfidence: number): Promise<DetectedFace[]> {
  if (img.channels !== 3) throw new Error('detectFaces expects RGB input');
  const api = await getFaceApi();
  const tf = api.tf as unknown as typeof TfJs;

  const tensor = tf.tensor3d(new Uint8Array(img.data), [img.height, img.width, 3], 'int32');
  try {
    const options =
      env.FACE_MODEL === 'tiny_face_detector'
        ? new api.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: minConfidence })
        : new api.SsdMobilenetv1Options({ minConfidence, maxResults: 20 });
    const detections = await api.detectAllFaces(tensor as unknown as FaceApi.TNetInput, options);
    return detections.map((d) => ({
      x: d.box.x,
      y: d.box.y,
      width: d.box.width,
      height: d.box.height,
      score: d.score,
    }));
  } finally {
    tensor.dispose();
  }
}
