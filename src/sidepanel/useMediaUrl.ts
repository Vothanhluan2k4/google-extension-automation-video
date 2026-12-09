import { useEffect, useState } from 'react';
import { getMediaBlob } from '../shared/storage-db';

export function useMediaUrl(mediaId: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!mediaId) {
      setUrl(null);
      return;
    }

    let active = true;
    let objUrl: string | null = null;

    void getMediaBlob(mediaId)
      .then((item) => {
        if (!active || !item) return;
        objUrl = URL.createObjectURL(item.blob);
        setUrl(objUrl);
      })
      .catch(() => {
        if (active) setUrl(null);
      });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [mediaId]);

  return url;
}
