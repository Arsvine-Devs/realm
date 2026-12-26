import { coreOrigins, siteOrigin } from '@arsvine/sdk/topology';

function resolveSiteOrigin(id: string, fallback: string): string {
  try {
    return siteOrigin(id);
  } catch {
    return fallback;
  }
}

export const realmOrigin: string = resolveSiteOrigin('realm', 'https://arsvine.com');
export const authOrigin: string = coreOrigins.auth;
export const contentOrigin: string = coreOrigins.content;
export const cdnOrigin: string = coreOrigins.cdn;
