import React from 'react';
import Link from 'next/link';
import styles from './ProjectCard.module.scss';
import { resolveRawAssetUrl } from '@/shared/lib/media';
import { getSafeExternalHref } from '@/shared/lib/safe-external-href';
import type { AssetReference } from '@/shared/types';

interface ProjectCardItem {
  id: string | number;
  title: string;
  description: string;
  tech: string[];
  link?: string;
  imageUrl: AssetReference;
  invertedImageUrl?: AssetReference;
  role?: string;
  year?: string;
  isConfidential?: boolean;
  liveUrl?: string;
}

interface ProjectCardProps<T extends ProjectCardItem> {
  project: T;
  href?: string;
  onClick?: (project: T) => void;
  onNavigateIntent?: (project: T) => void;
  isInverted: boolean;
  prioritizeImage?: boolean;
}

function ProjectCard<T extends ProjectCardItem>({
  project,
  href,
  onClick,
  onNavigateIntent,
  isInverted,
  prioritizeImage = false,
}: ProjectCardProps<T>) {
  const {
    title,
    description,
    tech,
    link,
    imageUrl,
    invertedImageUrl,
    role,
    year,
    isConfidential,
    liveUrl,
  } = project;

  const resolvedImageUrl = isInverted && invertedImageUrl ? invertedImageUrl : imageUrl;
  const coverUrl = resolveRawAssetUrl(resolvedImageUrl);

  const externalCardHref = !href && !onClick ? getSafeExternalHref(link) : null;
  const visitHref = getSafeExternalHref(liveUrl) ?? externalCardHref;

  return (
    <div className={`${styles.projectCard} ${isConfidential ? styles.confidentialCard : ''}`}>
      {href ? (
        <Link
          href={href}
          prefetch={false}
          className={styles.cardAction}
          aria-label={title}
          data-cursor-no-magnetic
          onNavigate={
            onClick
              ? (event) => {
                  event.preventDefault();
                  onClick(project);
                }
              : undefined
          }
          onPointerDown={(event) => {
            if (
              event.button === 0 &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              onNavigateIntent?.(project);
            }
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              onNavigateIntent?.(project);
            }
          }}
        />
      ) : onClick ? (
        <button
          type="button"
          className={styles.cardAction}
          aria-label={title}
          data-cursor-no-magnetic
          onClick={() => onClick(project)}
        />
      ) : externalCardHref ? (
        <a
          href={externalCardHref}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.cardAction}
          aria-label={title}
          data-cursor-no-magnetic
        />
      ) : null}
      <div className={styles.cardBorderTopLeft}></div>
      <div className={styles.cardBorderBottomRight}></div>

      <div className={styles.projectImageContainer}>
        {isConfidential && !resolvedImageUrl ? (
          <div className={`${styles.projectImagePlaceholder} ${styles.confidentialPlaceholder}`}>
            <span className={styles.confidentialIcon}>🔒</span>
            <span className={styles.confidentialLabel}>CONFIDENTIAL</span>
          </div>
        ) : (
          <div className={styles.projectImagePlaceholder}>
            {coverUrl && (
              // Catalog images are served directly from the CDN.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className={styles.projectCover}
                src={coverUrl}
                alt=""
                draggable={false}
                loading={prioritizeImage ? 'eager' : 'lazy'}
                fetchPriority={prioritizeImage ? 'high' : undefined}
                decoding="async"
              />
            )}
            <div className={styles.imageScanlineOverlay}></div>
          </div>
        )}
      </div>

      <div className={styles.projectContent}>
        {(role || year) && (
          <div className={styles.projectMeta}>
            {year && <span className={styles.projectYear}>{year}</span>}
            {role && <span className={styles.projectRole}>{role}</span>}
          </div>
        )}
        <h3 className={styles.projectTitle}>
          <span className={styles.titleBracket}>[</span>
          {title}
          <span className={styles.titleBracket}>]</span>
        </h3>
        <p className={styles.projectDescription}>{description}</p>
        <div className={styles.projectTech}>
          {tech.map((item: string, index: number) => (
            <span key={index} className={styles.techTag}>
              {item}
            </span>
          ))}
        </div>
      </div>
      {visitHref && (
        <a
          href={visitHref}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.projectLink}
          data-cursor-magnetic
        >
          Visit
        </a>
      )}
    </div>
  );
}

export default React.memo(ProjectCard) as typeof ProjectCard;
