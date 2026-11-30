import React from 'react';

interface BrandLogoProps {
  className?: string;
  iconOnly?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Official App Icon Mark
 * Uses the crisp rounded-square app icon matching the mobile launcher icon.
 */
export const GrowthMarkIcon: React.FC<{ className?: string; size?: number }> = ({
  className = '',
  size = 28,
}) => (
  <img
    src="/icon-192x192.png"
    alt="My Finance Manager"
    width={size}
    height={size}
    className={`shrink-0 rounded-xl bg-white object-contain shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700/60 ${className}`}
  />
);

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = '',
  iconOnly = false,
  size = 'md',
}) => {
  const iconPixel = size === 'sm' ? 26 : size === 'lg' ? 38 : 30;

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
