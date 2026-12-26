/**
 * Realm adapter over @arsvine/sdk/topology.
 * Fixed core origins live in @arsvine/sdk; site origins resolve from
 * ARS_WEB_ORIGINS / ARS_PUBLIC_ORIGINS with canonical production fallbacks.
 */
import { coreOrigins, platformConfig, siteOrigin } from '@arsvine/sdk/topology';

function resolveSiteOrigin(id, fallback) {
  try {
    return siteOrigin(id);
  } catch (error) {
    if (error instanceof Error && /^Unknown site origin:/.test(error.message)) {
      return fallback;
    }
    throw error;
  }
}

export const serviceOrigins = Object.freeze({
  realm: resolveSiteOrigin('realm', 'https://arsvine.com'),
  ripple: resolveSiteOrigin('ripple', 'https://ripple.arsvine.com'),
  maasp: resolveSiteOrigin('maasp', 'https://maasp.arsvine.com'),
  auth: coreOrigins.auth,
  content: coreOrigins.content,
  console: coreOrigins.console,
  cdn: coreOrigins.cdn,
  dl: coreOrigins.dl,
  status: coreOrigins.status,
  api: coreOrigins.api,
});

export { coreOrigins, platformConfig };
