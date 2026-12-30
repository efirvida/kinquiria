/** The layout module is re-exported so a test of the whole application names project paths as the code does. */
export { ADOPTED_LAYOUT, LEGACY_LAYOUT, layoutPath, layoutRelative } from "@kinquiria/core";
export { type AgentOptions, parseAgentScript, scriptAgent } from "./agent-setup.js";
export { type ApplicationOptions, createApplicationServer } from "./application.js";
export { type RefusingHttp, refusingHttp } from "./discover.js";
export type { WorkbenchServer } from "./dispatch.js";
export { type FakeEngram, type FakeMemory, fakeEngram } from "./fake-engram.js";
export { createFixtureProject, type FixtureProject } from "./fixture.js";
export { lookAtFolder } from "./folder-look.js";
export type { NbCell, NbOutput, Notebook } from "./ipynb.js";
export type { Canvas, CanvasEdge, CanvasNode } from "./json-canvas.js";
export {
  type CellUsage,
  createPythonKernel,
  type DisposableKernel,
  type KernelAvailability,
  kernelWorkerPath,
  type PythonKernelOptions,
  type PythonKernelRequest,
  pythonKernelAvailability,
} from "./kernel.js";
export type { Kernel } from "./notebook.js";
export * from "./protocol.js";
export type { StartupReadiness } from "./readiness.js";
export { unpackReviewCopy } from "./review-copies.js";
export {
  createWorkbenchServer,
  type WorkbenchServerOptions,
} from "./server.js";
export {
  createFileStreamer,
  parseRange,
  type StreamRequest,
  type StreamResponse,
} from "./stream.js";
export { type HttpOptions, serveHttp } from "./transport-http.js";
export { type MessagePortLike, servePort } from "./transport-port.js";
export { bringWritingHabits } from "./writing-habits.js";
