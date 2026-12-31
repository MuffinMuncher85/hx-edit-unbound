# Main-process workers

This folder contains the Node `worker_threads` used by the Electron main process:

- `usb-hardware.worker.ts` owns USB discovery and the live session.
- `LiveSessionWorker.ts` hosts the live session and its hardware lease.
- `usb-transfer.worker.ts` performs the asynchronous libusb transfers.

The NAM sidecar is a separate Python process managed by `../services/NamSidecarClient.ts`, not a worker here.
