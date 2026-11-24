// Replaces fetch in OpenTUI's parser worker with one that reports each call to the client as a
// worker log line and fails it, so a probe sees every download the worker tries and none reaches
// the network. Imported before the worker so the worker's modules see it.
import { parentPort } from "node:worker_threads";

export const FETCH_SPY_TAG = "fetch-spy";

globalThis.fetch = Object.assign(
  (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    parentPort?.postMessage({ type: "WORKER_LOG", logType: "warn", data: [FETCH_SPY_TAG, url] });
    return Promise.reject(new Error("the fetch spy blocks every request"));
  },
  { preconnect: () => {} },
);
