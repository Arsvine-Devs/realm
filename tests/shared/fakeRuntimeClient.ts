import { vi } from 'vitest';
import {
  NotProvisionedError,
  type CatalogPointer,
  type PlatformRuntimeClient,
  type PrivateAssetStreamResult,
  type RateLimitResult,
  type TelemetrySummary,
  type TotpVerifyResult,
} from '@arsvine/sdk/runtime';
import type { LogicalManifestEntry } from '@arsvine/sdk/media';

type FakeRuntimeOverrides = {
  rateLimit?: Partial<PlatformRuntimeClient['rateLimit']>;
  catalog?: Partial<PlatformRuntimeClient['catalog']>;
  content?: Partial<PlatformRuntimeClient['content']>;
  telemetry?: Partial<PlatformRuntimeClient['telemetry']>;
  secrets?: Partial<PlatformRuntimeClient['secrets']>;
  totp?: Partial<PlatformRuntimeClient['totp']>;
};

export type FakeRuntimeSpies = {
  client: PlatformRuntimeClient;
  rateLimit: {
    check: ReturnType<typeof vi.fn<PlatformRuntimeClient['rateLimit']['check']>>;
  };
  catalog: {
    pointer: ReturnType<typeof vi.fn<PlatformRuntimeClient['catalog']['pointer']>>;
    entries: ReturnType<typeof vi.fn<PlatformRuntimeClient['catalog']['entries']>>;
    readPrivate: ReturnType<typeof vi.fn<PlatformRuntimeClient['catalog']['readPrivate']>>;
  };
  content: {
    listPosts: ReturnType<typeof vi.fn<PlatformRuntimeClient['content']['listPosts']>>;
    getPost: ReturnType<typeof vi.fn<PlatformRuntimeClient['content']['getPost']>>;
    getVariant: ReturnType<typeof vi.fn<PlatformRuntimeClient['content']['getVariant']>>;
    streamAsset: ReturnType<typeof vi.fn<PlatformRuntimeClient['content']['streamAsset']>>;
    listTweetMonths: ReturnType<typeof vi.fn<PlatformRuntimeClient['content']['listTweetMonths']>>;
    getTweetMonth: ReturnType<typeof vi.fn<PlatformRuntimeClient['content']['getTweetMonth']>>;
  };
  telemetry: {
    record: ReturnType<typeof vi.fn<PlatformRuntimeClient['telemetry']['record']>>;
    summary: ReturnType<typeof vi.fn<PlatformRuntimeClient['telemetry']['summary']>>;
  };
  secrets: {
    get: ReturnType<typeof vi.fn<PlatformRuntimeClient['secrets']['get']>>;
  };
  totp: {
    verify: ReturnType<typeof vi.fn<PlatformRuntimeClient['totp']['verify']>>;
  };
  close: ReturnType<typeof vi.fn<() => void>>;
};

function unprovisioned(capability: string) {
  return async () => {
    throw new NotProvisionedError(capability);
  };
}

export function createFakeRuntimeClient(overrides: FakeRuntimeOverrides = {}): FakeRuntimeSpies {
  const rateLimitCheck = vi.fn<PlatformRuntimeClient['rateLimit']['check']>(
    overrides.rateLimit?.check ??
      (async (): Promise<RateLimitResult> => {
        throw new NotProvisionedError('rateLimit');
      }),
  );

  const catalogPointer = vi.fn<PlatformRuntimeClient['catalog']['pointer']>(
    overrides.catalog?.pointer ??
      (async (): Promise<CatalogPointer> => {
        throw new NotProvisionedError('catalog');
      }),
  );
  const catalogEntries = vi.fn<PlatformRuntimeClient['catalog']['entries']>(
    overrides.catalog?.entries ??
      (async (): Promise<readonly LogicalManifestEntry[]> => {
        throw new NotProvisionedError('catalog');
      }),
  );
  const catalogReadPrivate = vi.fn<PlatformRuntimeClient['catalog']['readPrivate']>(
    overrides.catalog?.readPrivate ??
      (async (): Promise<PrivateAssetStreamResult> => {
        throw new NotProvisionedError('catalog');
      }),
  );

  const listPosts = vi.fn<PlatformRuntimeClient['content']['listPosts']>(
    overrides.content?.listPosts ?? unprovisioned('content'),
  );
  const getPost = vi.fn<PlatformRuntimeClient['content']['getPost']>(
    overrides.content?.getPost ?? unprovisioned('content'),
  );
  const getVariant = vi.fn<PlatformRuntimeClient['content']['getVariant']>(
    overrides.content?.getVariant ?? unprovisioned('content'),
  );
  const streamAsset = vi.fn<PlatformRuntimeClient['content']['streamAsset']>(
    overrides.content?.streamAsset ??
      (async (): Promise<PrivateAssetStreamResult> => {
        throw new NotProvisionedError('content');
      }),
  );
  const listTweetMonths = vi.fn<PlatformRuntimeClient['content']['listTweetMonths']>(
    overrides.content?.listTweetMonths ?? unprovisioned('content'),
  );
  const getTweetMonth = vi.fn<PlatformRuntimeClient['content']['getTweetMonth']>(
    overrides.content?.getTweetMonth ?? unprovisioned('content'),
  );

  const telemetryRecord = vi.fn<PlatformRuntimeClient['telemetry']['record']>(
    overrides.telemetry?.record ?? unprovisioned('telemetry'),
  );
  const telemetrySummary = vi.fn<PlatformRuntimeClient['telemetry']['summary']>(
    overrides.telemetry?.summary ??
      (async (): Promise<TelemetrySummary> => {
        throw new NotProvisionedError('telemetry');
      }),
  );

  const secretsGet = vi.fn<PlatformRuntimeClient['secrets']['get']>(
    overrides.secrets?.get ?? unprovisioned('secrets'),
  );
  const totpVerify = vi.fn<PlatformRuntimeClient['totp']['verify']>(
    overrides.totp?.verify ??
      (async (): Promise<TotpVerifyResult> => {
        throw new NotProvisionedError('totp');
      }),
  );
  const close = vi.fn<() => void>();

  const client: PlatformRuntimeClient = {
    kv: {
      get: unprovisioned('kv'),
      set: unprovisioned('kv'),
      delete: unprovisioned('kv'),
    },
    rateLimit: {
      check: rateLimitCheck,
    },
    catalog: {
      pointer: catalogPointer,
      entries: catalogEntries,
      readPrivate: catalogReadPrivate,
    },
    content: {
      listPosts,
      getPost,
      getVariant,
      streamAsset,
      listTweetMonths,
      getTweetMonth,
    },
    telemetry: {
      record: telemetryRecord,
      summary: telemetrySummary,
    },
    risk: {
      emit: unprovisioned('risk'),
      evaluate: unprovisioned('risk'),
    },
    db: {
      query: unprovisioned('db'),
      batch: unprovisioned('db'),
    },
    secrets: {
      get: secretsGet,
    },
    totp: {
      verify: totpVerify,
    },
    close,
  };

  return {
    client,
    rateLimit: { check: rateLimitCheck },
    catalog: {
      pointer: catalogPointer,
      entries: catalogEntries,
      readPrivate: catalogReadPrivate,
    },
    content: {
      listPosts,
      getPost,
      getVariant,
      streamAsset,
      listTweetMonths,
      getTweetMonth,
    },
    telemetry: {
      record: telemetryRecord,
      summary: telemetrySummary,
    },
    secrets: { get: secretsGet },
    totp: { verify: totpVerify },
    close,
  };
}
