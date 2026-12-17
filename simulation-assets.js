// Local source defaults; Pages emits content-addressed URLs using the common GameKit builder.
export { createSimulationHost, bindSimulationPacketTransport } from './vendor/simulation-host.js';
export const runtimeModuleUrl = new URL('./simulation-runtime.mjs', import.meta.url);
export const workerUrl = new URL('./vendor/simulation-host-worker.js', import.meta.url);
