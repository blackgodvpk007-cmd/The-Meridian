import { useState } from 'react';
import { Newspaper } from 'lucide-react';

interface EditorialImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  priority?: boolean;
}

export function EditorialImage({
  src,
  alt,
  className = '',
  fallbackLabel,
  priority = false,
}: EditorialImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#490016] via-[#66001F] to-[#2d0a14] text-[#FFEEDD] ${className}`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 25%, #FFD8BE 0%, transparent 45%), radial-gradient(circle at 80% 80%, #FFEEDD 0%, transparent 40%)',
          }}
        />
        <div className="relative flex flex-col items-center gap-2 px-4 text-center">
          <Newspaper className="h-6 w-6 opacity-80" strokeWidth={1.5} aria-hidden="true" />
          {fallbackLabel && (
            <span className="font-editorial text-sm tracking-wide opacity-90">{fallbackLabel}</span>
          )}
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
