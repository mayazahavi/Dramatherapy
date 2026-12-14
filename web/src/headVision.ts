// Dynamic import keeps the optional trial independent of the production bundle.
// Only the development installer supplies these version-pinned, same-origin files.
type Landmark = { x: number; y: number };
type Matrix = { data: number[] };
type Landmarker = {
  detectForVideo(
    video: HTMLVideoElement,
    time: number,
  ): {
    faceLandmarks: Landmark[][];
    facialTransformationMatrixes: Matrix[];
  };
  close(): void;
};
type Vision = {
  FilesetResolver: { forVisionTasks(path: string): Promise<unknown> };
  FaceLandmarker: { createFromOptions(files: unknown, options: object): Promise<Landmarker> };
};

export async function loadHeadVision() {
  if (!import.meta.env.DEV || !['localhost', '127.0.0.1'].includes(location.hostname))
    throw Error('Local trials only');
  const base = '/gesture-trial/';
  const path = location.origin + base + 'vision_bundle.mjs';
  const { FilesetResolver, FaceLandmarker } = (await import(/* @vite-ignore */ path)) as Vision;
  const files = await FilesetResolver.forVisionTasks(base + 'wasm');
  const detector = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + 'face_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 2,
    minFaceDetectionConfidence: 0.65,
    minFacePresenceConfidence: 0.65,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: true,
  });
  return {
    close: () => detector.close(),
    detect(video: HTMLVideoElement) {
      const { faceLandmarks, facialTransformationMatrixes } = detector.detectForVideo(
        video,
        performance.now(),
      );
      if (faceLandmarks.length !== 1 || facialTransformationMatrixes.length !== 1) return;
      // Reject extreme rotations. Use head translation, not eye tracking, for targeting.
      const m = facialTransformationMatrixes[0].data;
      if (!(m[10] > 0.74 && m[5] > 0.7)) return;
      const face = faceLandmarks[0];
      const left = face[234],
        right = face[454],
        forehead = face[10],
        chin = face[152];
      if (![left, right, forehead, chin].every((p) => p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1)) return;
      return {
        x: ((left.x + right.x) / 2) * video.videoWidth,
        y: ((forehead.y + chin.y) / 2) * video.videoHeight,
        width: Math.abs(right.x - left.x) * video.videoWidth,
      };
    },
  };
}
