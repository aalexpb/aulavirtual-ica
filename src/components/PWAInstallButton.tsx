import { useEffect, useRef, useState } from 'react';
import { MonitorDown, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isInstalling, isIOS, promptInstall } = usePWAInstall();
  const [showFallbackHelp, setShowFallbackHelp] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showFallbackHelp) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowFallbackHelp(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setShowFallbackHelp(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [showFallbackHelp]);

  if (isInstalled) {
    return null;
  }

  async function handleClick() {
    if (isInstallable) {
      setShowFallbackHelp(false);
      const outcome = await promptInstall();
      if (outcome === 'unavailable') {
        setShowFallbackHelp(true);
      }
      return;
    }
    setShowFallbackHelp((prev) => !prev);
  }

  return (
    <div ref={containerRef} className="inline-flex flex-col items-start gap-2.5 max-w-md">
      <button
        type="button"
        onClick={handleClick}
        disabled={isInstalling}
        aria-expanded={!isInstallable ? showFallbackHelp : undefined}
        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#1c3556] bg-[#0a1a30]/85 hover:bg-[#0d1f38] hover:border-[#e7c77f]/50 text-xs sm:text-sm font-medium text-[#b4c5dc] hover:text-[#f8fafc] transition-colors cursor-pointer disabled:opacity-60"
      >
        <MonitorDown className="w-4 h-4 text-[#e7c77f] shrink-0" aria-hidden="true" />
        <span>{isInstalling ? 'Instalando aplicación...' : 'Instalar app en escritorio'}</span>
      </button>

      {showFallbackHelp && (
        <div
          role="status"
          className="rounded-xl border border-[#1c3556] bg-[#0a1a30] px-4 py-3 text-xs leading-relaxed text-[#b4c5dc] shadow-xl flex items-start gap-3"
        >
          <p className="flex-1">
            {isIOS ? (
              <>
                Para instalar <span className="text-[#f8fafc] font-medium">Aula Virtual ICA</span>,
                toca el botón <span className="text-[#e7c77f] font-medium">Compartir</span> en
                Safari y elige{' '}
                <span className="text-[#f8fafc] font-medium">Agregar a pantalla de inicio</span>.
              </>
            ) : (
              <>
                Haz clic en el ícono de instalación{' '}
                <span className="text-[#e7c77f] font-medium">(monitor con flecha)</span> en el
                extremo derecho de la barra de direcciones de Chrome o Edge, o abre el menú del
                navegador y elige{' '}
                <span className="text-[#f8fafc] font-medium">Instalar Aula Virtual ICA</span>.
              </>
            )}
          </p>
          <button
            type="button"
            onClick={() => setShowFallbackHelp(false)}
            aria-label="Cerrar aviso de instalación"
            className="p-1 -m-1 rounded-md text-[#9db2cb] hover:text-[#f8fafc] hover:bg-[#172d4a]/60 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
