import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";

globalThis.postMessage = (message, transfer) =>
  parentPort.postMessage(message, transfer);
await import(pathToFileURL(workerData.modulePath).href);
parentPort.on("message", (data) => globalThis.onmessage({ data }));
