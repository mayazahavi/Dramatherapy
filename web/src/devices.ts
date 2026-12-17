// Session-local preferences. Preview streams and device identifiers are never stored on disk.
export type DeviceChoice = {
  cameraId: string;
  microphoneId: string;
  speakerId: string;
  cameraOn: boolean;
  microphoneOn: boolean;
};
let choice: DeviceChoice = {
  cameraId: '',
  microphoneId: '',
  speakerId: '',
  cameraOn: false,
  microphoneOn: false,
};
export const readDeviceChoice = () => ({ ...choice });
export function chooseDevices(next: DeviceChoice) {
  choice = { ...next };
}
// Join preferences are consumed once, never restored by a reload or resume.
export function takeJoinDevices() {
  const { cameraOn, microphoneOn } = choice;
  choice = { ...choice, cameraOn: false, microphoneOn: false };
  return { cameraOn, microphoneOn };
}
// A therapist starts only the devices still on when they click Start in this room.
let hostPreview: { room: string; camera: boolean; mic: boolean } | undefined;
export function prepareHostMedia(room: string, camera: boolean, mic: boolean) {
  hostPreview = { room, camera, mic };
}
export function takeHostMedia(room?: string) {
  const pending = hostPreview;
  if (!room || pending?.room === room) hostPreview = undefined;
  return room && pending?.room === room ? pending : undefined;
}
export function resetDevices() {
  hostPreview = undefined;
  choice = { cameraId: '', microphoneId: '', speakerId: '', cameraOn: false, microphoneOn: false };
}
