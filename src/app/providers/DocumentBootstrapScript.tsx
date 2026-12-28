'use client';

import { useServerInsertedHTML } from 'next/navigation';
import { useRef } from 'react';

interface DocumentBootstrapScriptProps {
  script: string;
}

export default function DocumentBootstrapScript({ script }: DocumentBootstrapScriptProps) {
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return <script id="document-bootstrap" dangerouslySetInnerHTML={{ __html: script }} />;
  });

  return null;
}
