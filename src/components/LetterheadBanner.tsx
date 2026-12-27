/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { clampLogoSize, sanitizeLogoSrc } from '../utils/logoUtils';

interface LetterheadBannerProps {
  logoLeft?: string;
  logoRight?: string;
  logoLeftSize?: number;
  logoRightSize?: number;
  className?: string;
  children: React.ReactNode;
}

export const LetterheadBanner: React.FC<LetterheadBannerProps> = ({
  logoLeft,
  logoRight,
  logoLeftSize,
  logoRightSize,
  className = '',
  children,
}) => {
  const leftSrc = sanitizeLogoSrc(logoLeft);
  const rightSrc = sanitizeLogoSrc(logoRight);
  const leftPx = clampLogoSize(logoLeftSize);
  const rightPx = clampLogoSize(logoRightSize);

  if (!leftSrc && !rightSrc) {
    return <div className={`text-center ${className}`}>{children}</div>;
  }

  const slotMinWidth = Math.max(leftSrc ? leftPx : 0, rightSrc ? rightPx : 0);

  return (
    <div className={`flex items-center justify-between gap-4 ${className}`}>
      <div
        className="shrink-0 flex items-center justify-start"
        style={{ minWidth: `${slotMinWidth}px` }}
      >
        {leftSrc && (
          <img
            src={leftSrc}
            alt="Logo Kiri"
            className="object-contain block max-w-[160px]"
            style={{ height: `${leftPx}px`, width: 'auto' }}
          />
        )}
      </div>

      <div className="flex-1 min-w-0 text-center">{children}</div>

      <div
        className="shrink-0 flex items-center justify-end"
        style={{ minWidth: `${slotMinWidth}px` }}
      >
        {rightSrc && (
          <img
            src={rightSrc}
            alt="Logo Kanan"
            className="object-contain block max-w-[160px]"
            style={{ height: `${rightPx}px`, width: 'auto' }}
          />
        )}
      </div>
    </div>
  );
};
