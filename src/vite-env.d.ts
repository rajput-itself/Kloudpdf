/// <reference types="vite/client" />

export interface AppVersionInfo {
  version: string;
  commitSha: string;
  buildId: string;
  buildTimestamp: string;
}

declare global {
  const __APP_VERSION_INFO__: AppVersionInfo | undefined;
}
