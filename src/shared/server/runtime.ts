import { createRuntimeClient, type PlatformRuntimeClient } from '@arsvine/sdk/runtime';

let defaultClient: PlatformRuntimeClient | null = null;
let testClient: PlatformRuntimeClient | null = null;
let clientGeneration = 0;

export function getRuntimeClient(): PlatformRuntimeClient {
  if (testClient) return testClient;
  if (!defaultClient) {
    defaultClient = createRuntimeClient();
  }
  return defaultClient;
}

export function getRuntimeClientGeneration(): number {
  return clientGeneration;
}

export function setRuntimeClientForTest(client: PlatformRuntimeClient | null): void {
  testClient = client;
  if (defaultClient) {
    defaultClient.close();
    defaultClient = null;
  }
  clientGeneration += 1;
}
