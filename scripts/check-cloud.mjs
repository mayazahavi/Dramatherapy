// Read-only scoped check: the request filters for a fresh random non-patient room.
import { RoomServiceClient } from "livekit-server-sdk";
import { randomUUID } from "node:crypto";
import { cloudSettings } from "./cloud-settings.mjs";
try {
  const e = cloudSettings();
  const svc = new RoomServiceClient(
    e.LIVEKIT_URL.replace(/^wss:/, "https:"),
    e.LIVEKIT_API_KEY,
    e.LIVEKIT_API_SECRET,
    { requestTimeout: 8 },
  );
  const rooms = await svc.listRooms(["stage-connectivity-" + randomUUID()]);
  if (!Array.isArray(rooms) || rooms.length !== 0)
    throw Error("Unexpected verification result");
  console.log(
    "PASS: authenticated LiveKit Cloud room service request. No room created or media transmitted.",
  );
} catch (e) {
  console.error(
    "Could not verify LiveKit Cloud connection. HTTP status:",
    String(e?.status ?? e?.statusCode ?? "unavailable"),
    "network code:",
    String(e?.cause?.code ?? e?.code ?? "unavailable")
      .replace(/[^A-Za-z_0-9.-]/g, "")
      .slice(0, 40),
  );
  process.exitCode = 1;
}
