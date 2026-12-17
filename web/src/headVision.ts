// Dynamic import keeps the optional trial independent of the production bundle.
// Both environments serve version-pinned files from the app origin.
export const hostedTrial = import.meta.env?.RENDER_TRIAL === true && location.protocol === 'https:';
export const gestureEnvironment = hostedTrial ||
  (import.meta.env?.DEV && ['localhost', '127.0.0.1'].includes(location.hostname));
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
type HandTracker = {
  detectForVideo(video: HTMLVideoElement, time: number): { landmarks: Landmark[][] };
  close(): void;
};
type Vision = {
  HandLandmarker: { createFromOptions(files: unknown, options: object): Promise<HandTracker> };
  FilesetResolver: { forVisionTasks(path: string): Promise<unknown> };
  FaceLandmarker: { createFromOptions(files: unknown, options: object): Promise<Landmarker> };
};

// Use the relative nose position rather than absolute image pixels for rotation.
// A centered face can turn without translating across the whole frame.
export function headPose(face: Landmark[], videoWidth: number, videoHeight: number) {
  const nose = face[1],
    left = face[234],
    right = face[454],
    forehead = face[10],
    chin = face[152];
  if (![nose, left, right, forehead, chin].every((p) => p && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1))
    return;
  const x = (left.x + right.x) / 2,
    y = (forehead.y + chin.y) / 2;
  const width = Math.abs(right.x - left.x) * videoWidth;
  if (width <= 0 || chin.y <= forehead.y) return;
  // The forehead and chin follow the nose when nodding. Measure both
  // directions from the cheek midpoint, using a single pixel scale so
  // vertical motion is preserved on portrait and landscape cameras.
  const cheekY = (left.y + right.y) / 2;
  return {
    x: x * videoWidth,
    y: y * videoHeight,
    width,
    turn: ((nose.x - x) * videoWidth) / width,
    tilt: ((nose.y - cheekY) * videoHeight) / width,
  };
}

export async function loadHeadVision(hand = false) {
  if (
    !gestureEnvironment || import.meta.env.VITE_HEAD_ASSETS === '0'
  )
    throw Error('Gesture trial unavailable');
  const base = '/gesture-trial/';
  const path = location.origin + base + 'vision_bundle.mjs';
  const { FilesetResolver, FaceLandmarker, HandLandmarker } = (await import(/* @vite-ignore */ path)) as Vision;
  const files = await FilesetResolver.forVisionTasks(base + 'wasm');
  if (hand) {
    const tracker = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: base + 'hand_landmarker.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    return {
      close: () => tracker.close(),
      detect(video: HTMLVideoElement) {
        const { landmarks } = tracker.detectForVideo(video, performance.now());
        if (landmarks.length > 1) return;
        return (landmarks[0] ?? []).map(p => ({ x: p.x * video.videoWidth, y: p.y * video.videoHeight }));
      },
    };
  }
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
      // Reject extreme rotations before comparing the direction to the neutral pose.
      const m = facialTransformationMatrixes[0].data;
      if (!(m[10] > 0.74 && m[5] > 0.7)) return;
      return headPose(faceLandmarks[0], video.videoWidth, video.videoHeight);
    },
  };
}
