import React from 'react';

interface BrandLogoProps {
  className?: string;
  iconOnly?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Official App Icon Mark
 * Transparent emblem that blends seamlessly with any light or dark background.
 */
export const GrowthMarkIcon: React.FC<{ className?: string; size?: number }> = ({
  className = '',
  size = 28,
}) => {
  const widthPx = Math.round(size * 1.28);
  return (
    <img
      src="/app-emblem-transparent.png"
      alt="My Finance Manager"
      width={widthPx}
      height={size}
      className={`shrink-0 bg-transparent object-contain dark:drop-shadow-[0_0_4px_rgba(255,255,255,0.45)] ${className}`}
    />
  );
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = '',
  iconOnly = false,
  size = 'md',
}) => {
  const iconPixel = size === 'sm' ? 24 : size === 'lg' ? 36 : 28;

  return (
    <div className={`flex items-center gap-2 sm:gap-2.5 bg-transparent select-none min-w-0 ${className}`}>
      <GrowthMarkIcon size={iconPixel} />

      {!iconOnly && (
        <div className="flex flex-col leading-tight min-w-0">
          <span className="text-xs sm:text-sm md:text-base font-extrabold tracking-tight text-slate-900 dark:text-white transition-colors truncate">
            My <span className="text-emerald-600 dark:text-emerald-400">Finance</span> Manager
          </span>
        </div>
      )}
    </div>
  );
};
