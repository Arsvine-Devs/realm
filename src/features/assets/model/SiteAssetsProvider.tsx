import { createContext, useContext, type ReactNode } from 'react';
import { SITE_IMAGE_FALLBACKS } from '../contracts/site-assets';

type SiteImageKey = keyof typeof SITE_IMAGE_FALLBACKS;
export type SiteImageUrls = Partial<Record<SiteImageKey, string>>;

const SiteAssetsContext = createContext<SiteImageUrls>({});

export function SiteAssetsProvider({
  children,
  assets,
}: {
  children: ReactNode;
  assets: SiteImageUrls;
}) {
  return <SiteAssetsContext.Provider value={assets}>{children}</SiteAssetsContext.Provider>;
}

export function useSiteImage(key: SiteImageKey) {
  return useContext(SiteAssetsContext)[key] ?? SITE_IMAGE_FALLBACKS[key];
}
