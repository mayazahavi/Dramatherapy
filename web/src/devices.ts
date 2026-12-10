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
export function resetDevices() {
  choice = { cameraId: '', microphoneId: '', speakerId: '', cameraOn: false, microphoneOn: false };
}
