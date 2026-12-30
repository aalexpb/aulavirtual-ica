import { useState } from 'react';
import { ICA_LOGO_PATH } from '../utils/classroomHelpers';

interface IcaLogoProps {
  className?: string;
}

export function IcaLogo({ className = 'h-10 w-auto' }: IcaLogoProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className="font-display text-lg font-semibold tracking-wide text-[#f8fafc] whitespace-nowrap shrink-0">
        ICA
      </span>
    );
  }

  return (
    <img
      src={ICA_LOGO_PATH}
      alt="Idiomas con Alex"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-contain select-none shrink-0`}
    />
  );
}
